// The route's day: every stop with when to arrive and how long to stay, and the drive between them.
// Hours are the plan's own; a stop without them simply has none. Drives are estimates.

import { Link } from 'react-router-dom';
import { Accessibility, Car, ChevronLeft, Clock, Droplets, Leaf, Lightbulb } from 'lucide-react';
import type { PublicTripLocation } from '../../api';
import { fromMinutes, toMinutes } from '../../utils/routeSchedule';
import IconText from '../IconText';
import { C, kmText, minutesText } from './routeFacts';

const isTime = (t?: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t ?? '');

/** Start and end of the day and what it is made of; only the parts that are known. */
// eslint-disable-next-line react-refresh/only-export-components
export function daySummary(stops: PublicTripLocation[]) {
  const first = stops[0], last = stops.at(-1);
  const stay = stops.every(s => s.duration_minutes) ? stops.reduce((n, s) => n + s.duration_minutes!, 0) : null;
  const legs = stops.slice(1);
  const sum = (k: 'drive_minutes' | 'drive_km') => (legs.length && legs.every(s => s[k] != null) ? legs.reduce((n, s) => n + Number(s[k]), 0) : null);
  return {
    start: isTime(first?.arrival_time) ? first!.arrival_time! : null,
    end: isTime(last?.arrival_time) && last?.duration_minutes ? fromMinutes(toMinutes(last.arrival_time!) + last.duration_minutes) : null,
    stay, drive: sum('drive_minutes'), km: sum('drive_km'),
  };
}

export default function RouteTimeline({ stops }: Readonly<{ stops: PublicTripLocation[] }>) {
  const day = daySummary(stops);
  const totals = [
    day.start && ['שעות', day.end ? `${day.start}–${day.end}` : `מ־${day.start}`],
    day.stay && ['במקומות', minutesText(day.stay)],
    day.drive != null && ['נסיעה בין העצירות', `כ־${minutesText(day.drive) ?? 'דקה'}${kmText(day.km) ? `, ${kmText(day.km)}` : ''}`],
  ].filter(Boolean) as [string, string][];
  const today = new Date().toLocaleDateString('he-IL', { weekday: 'long' }).replace('יום ', '');

  return (
    <>
      {totals.length > 0 && (
        <dl style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 28px', margin: '0 0 18px', padding: '12px 14px', background: C.soft, borderRadius: 12 }}>
          {totals.map(([k, v]) => (
            <div key={k}><dt style={{ fontSize: 12, color: '#475569' }}>{k}</dt><dd style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.deep }}>{v}</dd></div>
          ))}
        </dl>
      )}
      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {stops.map((s, i) => {
          const hours = s.opening_hours ?? [];
          const todayHours = hours.find(h => h.includes(today));
          const arrive = isTime(s.arrival_time) ? s.arrival_time : null, stay = minutesText(s.duration_minutes);
          const facts = [s.has_water && [Droplets, 'יש מים'], s.has_shade && [Leaf, 'יש צל'], s.accessible && [Accessibility, 'נגיש']].filter(Boolean) as [typeof Leaf, string][];
          const place = `/POIDetail?id=${s.location_id}`;
          return (
            <li key={s.id}>
              {i > 0 && (s.drive_minutes != null || s.drive_km != null) && (
                <div style={{ display: 'flex', alignItems: 'center', minHeight: 40, marginInlineStart: 15, paddingInlineStart: 28, borderInlineStart: `2px dashed #a7d8c5`, fontSize: 13, color: C.muted }}>
                  <IconText icon={Car} size={14} gap={6}>{[s.drive_minutes != null && `כ־${minutesText(s.drive_minutes) ?? 'דקה'} נסיעה`, kmText(s.drive_km)].filter(Boolean).join(' · ')}</IconText>
                </div>
              )}
              <div style={{ display: 'flex', gap: 12, padding: '6px 0 10px' }}>
                <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: '50%', background: '#047857', color: '#fff', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {(arrive || stay) && (
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#047857', minHeight: 24, display: 'flex', alignItems: 'center' }}>
                      <IconText icon={Clock} size={14} gap={6}>{[arrive && `הגעה ב־${arrive}`, stay && `שהייה ${stay}`].filter(Boolean).join(' · ')}</IconText>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 4 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, lineHeight: 1.35 }}>
                        {s.location_id ? <Link to={place} style={{ color: C.ink, textDecoration: 'none' }}>{s.name}</Link> : s.name}
                      </h3>
                      <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>{[s.category, s.region_name].filter(Boolean).join(' · ')}</div>
                    </div>
                    {s.main_image && <img src={s.main_image} alt="" loading="lazy" decoding="async" onError={e => { e.currentTarget.style.display = 'none'; }} style={{ width: 96, height: 76, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }} />}
                  </div>
                  {s.description && <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.65, color: C.text }}>{s.description}</p>}
                  {s.smart_insight && s.smart_insight !== s.description && <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.65, color: C.deep, display: 'flex', gap: 6 }}><Lightbulb size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 4 }} />{s.smart_insight}</p>}
                  {facts.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 8, fontSize: 13, color: '#475569', fontWeight: 600 }}>{facts.map(([icon, text]) => <IconText key={text} icon={icon} size={14} gap={5} color={C.accent}>{text}</IconText>)}</div>}
                  {hours.length > 0 && (
                    <details style={{ marginTop: 8, fontSize: 13, color: '#475569' }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 700, padding: '4px 0' }}>שעות פתיחה{todayHours ? `, ${todayHours}` : ''}</summary>
                      <ul style={{ margin: '4px 0 0', paddingInlineStart: 18, lineHeight: 1.8 }}>{hours.map(h => <li key={h}>{h}</li>)}</ul>
                    </details>
                  )}
                  {!!s.location_id && <Link to={place} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, minHeight: 36, fontSize: 14, fontWeight: 700, color: '#047857', textDecoration: 'none' }}>לעמוד המקום <ChevronLeft size={15} aria-hidden="true" /></Link>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
