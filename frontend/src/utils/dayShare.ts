// Taking a planned day on the road: navigation links, a WhatsApp summary and a short packing list.
// Everything comes from the plan itself and is built on the device.

import type { AgentPlan, AgentPlanStop, Trip } from '../api';
import type { PlanEdits } from '../components/AgentPlanView';
import { googleMapsRouteUrl, toMinutes } from './routeSchedule';
import { planWarnings } from './planLabels';
import { frameToSave, stopsToSave } from './savedTrip';
import { stayText } from './stayText';

export const wazeUrl = (lat: number, lng: number) => `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;

/** The plan as a saved trip looks. `api.trips.create` takes it as is. */
export function planToTrip(plan: AgentPlan, edits: Pick<PlanEdits, 'stops' | 'distanceKm' | 'endTime' | 'home'>, groupType?: string): Trip {
  const { stops, home } = edits;
  // A sentence about a place that was taken out isn't true of this day any more.
  const gone = plan.stops.filter(s => !stops.some(x => x.id === s.id)).map(s => s.name);
  const still = (text: string) => (gone.length ? text.split(/(?<=[.!?])\s+/).filter(x => !gone.some(n => x.includes(n))).join(' ') : text);
  return {
    id: 'plan', name: plan.title.slice(0, 120), description: still(plan.overview), why: still(plan.why) || null,
    conditions: { date: plan.date, forecast_available: plan.forecastAvailable, note: plan.conditionsNote, warnings: planWarnings(plan, stops), safety: plan.safetyFooter },
    region: stops.find(s => s.region)?.region ?? undefined, group_type: groupType,
    day_frame: frameToSave(plan.departure, home),
    total_duration_hours: Math.round(Math.max(0, toMinutes(edits.endTime) - toMinutes(plan.departure?.time ?? plan.startTime)) / 6) / 10,
    total_distance_km: edits.distanceKm,
    stops: stopsToSave(stops).map((s, i) => ({ ...s, latitude: stops[i].lat, longitude: stops[i].lng, category: stops[i].category })),
  };
}

const placed = (trip: Trip) => (trip.stops || []).flatMap(s => (s.latitude != null && s.longitude != null ? [{ lat: Number(s.latitude), lng: Number(s.longitude) }] : []));
export const wholeRouteUrl = (trip: Trip) => googleMapsRouteUrl(placed(trip));

/**
 * The day in a message. It never says where the day starts or ends: that is often someone's home.
 * `link`: the trip's own page, when whoever gets it can open it.
 */
export function shareText(trip: Trip, link?: string | null): string {
  const date = trip.conditions?.date ? new Date(`${trip.conditions.date}T12:00:00`) : null;
  const day = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const { departure, arrival } = trip.day_frame ?? {};
  const hours = [departure && `יוצאים ב-${departure.time}`, arrival && `מסיימים בערך ב-${arrival.time}`].filter(Boolean).join(', ');
  const maps = wholeRouteUrl(trip);
  return [
    `*${trip.name}*`, [day, hours].filter(Boolean).join(' · '), '',
    ...(trip.stops || []).map((s, i) => `${i + 1}. ${s.arrival_time ? `${s.arrival_time} ` : ''}${s.poi_name} (${stayText(s.duration_minutes || 60)})`),
    ...(maps ? ['', `ניווט: ${maps}`] : []), ...(link ? [`המסלול המלא: ${link}`] : []),
  ].join('\n').replace(/\n{3,}/g, '\n\n');
}
export const whatsappUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export interface PackingFacts {
  categories: string[]; hasWater: boolean; /** The day itself, YYYY-MM-DD. */ date?: string; /** Weather lines or codes. */ weather: string;
  endTime?: string; sunset?: string; kids?: boolean; stroller?: boolean; dog?: boolean;
}

/** November to March: too cold to go into a spring or the sea. */
const isColdSeason = (date?: string) => !!date && [11, 12, 1, 2, 3].includes(Number(date.slice(5, 7)));

/** Up to eight things, each because of something in this day. */
export function packingList(f: PackingFacts): string[] {
  const any = (...c: string[]) => f.categories.some(x => c.some(k => x.includes(k)));
  const hot = /חום|חם|heat/.test(f.weather);
  const wet = /גשם|סופ|שיטפון|שיטפונות|rain|storm|flood/.test(f.weather);
  const late = !!f.endTime && !!f.sunset && toMinutes(f.endTime) > toMinutes(f.sunset) - 30;
  return [
    hot ? 'לפחות 3 ליטר מים לאדם' : 'מים, ליטר וחצי לאדם לפחות',
    'טלפון טעון וסוללה ניידת',
    hot || any('חוף', 'מדבר', 'נוף', 'מצפה', 'תצפית') ? 'כובע וקרם הגנה' : '',
    any('נחל', 'יער', 'שמורת', 'מסלול', 'הר', 'מערה', 'מכתש') ? 'נעליים סגורות עם סוליה טובה' : '',
    !isColdSeason(f.date) && (f.hasWater || any('מעיין', 'נחל', 'חוף', 'מים')) ? 'בגד ים, מגבת ונעלי מים' : '',
    isColdSeason(f.date) && !wet ? 'שכבה חמה' : '',
    wet ? 'מעיל גשם ובגדים להחלפה' : '',
    late || any('מערה') ? 'פנס' : '',
    f.kids ? 'נשנושים ובגדים להחלפה לילדים' : '',
    f.stroller ? 'מנשא, למקרה שהשביל לא מתאים לעגלה' : '',
    f.dog ? 'רצועה, קערה ומים לכלב' : '',
  ].filter(Boolean).slice(0, 8);
}

export const planPacking = (plan: AgentPlan, stops: AgentPlanStop[], endTime: string, who: Pick<PackingFacts, 'kids' | 'stroller' | 'dog'>): string[] => packingList({
  categories: stops.map(s => s.category), hasWater: stops.some(s => s.hasWater), weather: [...stops.flatMap(s => s.conditions), plan.conditionsNote ?? ''].join(' '),
  date: plan.date, endTime, sunset: plan.sunset, ...who,
});

export const tripPacking = (trip: Trip): string[] => packingList({
  categories: (trip.stops || []).map(s => s.category ?? ''), hasWater: false, date: trip.conditions?.date, kids: trip.group_type === 'משפחה',
  weather: [trip.conditions?.note ?? '', ...(trip.conditions?.warnings ?? []).filter(w => !w.includes('לא נכלל'))].join(' '),
});
