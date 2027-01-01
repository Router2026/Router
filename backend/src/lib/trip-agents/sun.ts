// Sunrise and sunset worked out from the date and the place (NOAA sunrise equation, good to ~2 minutes):
// "until dark" needs an hour also when the forecast doesn't reach the trip day. No network, no model.

import { formatTime } from "@/lib/ai-route/sequence";

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function israelClock(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return formatTime(get("hour") * 60 + get("minute"));
}

/** "HH:MM" in Israel. `date` is "YYYY-MM-DD". */
export function sunTimes(date: string, at: { lat: number; lng: number }): { sunrise: string; sunset: string } {
  const jd = Date.parse(`${date}T12:00:00Z`) / 86_400_000 + 2440587.5;
  const noon = Math.round(jd - 2451545 + 0.0008) - at.lng / 360;
  const M = (357.5291 + 0.98560028 * noon) % 360;
  const center = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
  const lambda = (M + center + 180 + 102.9372) % 360;
  const transit = 2451545 + noon + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * lambda));
  const sinDec = Math.sin(rad(lambda)) * Math.sin(rad(23.4397));
  const cosW = (Math.sin(rad(-0.833)) - Math.sin(rad(at.lat)) * sinDec) / (Math.cos(rad(at.lat)) * Math.cos(Math.asin(sinDec)));
  const half = deg(Math.acos(Math.min(1, Math.max(-1, cosW)))) / 360;
  const clock = (j: number) => israelClock((j - 2440587.5) * 86_400_000);
  return { sunrise: clock(transit - half), sunset: clock(transit + half) };
}
