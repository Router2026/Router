// GET /trips/public/:id/weather — the forecast where the route starts, today and the next two days
// (Open-Meteo, the planner's own source). `days` is empty when there is no position or no forecast.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { cacheGet, cacheSet } from "@/lib/cache/mem-cache";
import { getPublicTripById } from "@/lib/public-trips/public-trips-service";
import { fetchOpenMeteo } from "@/lib/trip-agents/conditions-agent";
import { israelToday } from "@/lib/trip-agents/llm";

const DAYS = 3;
const CACHE_SECONDS = 1800;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const viewer = await getUserFromRequest(req).catch(() => null);
    const trip = /^\d{1,9}$/.test(id) ? await getPublicTripById(Number(id), viewer) : null;
    if (!trip) return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    const first = trip.locations.find((s) => s.latitude !== 0 || s.longitude !== 0);
    if (!first) return NextResponse.json(successResponse({ place: null, days: [] }));

    const today = israelToday(new Date()).date;
    const key = `route-weather:${first.latitude.toFixed(2)},${first.longitude.toFixed(2)}:${today}`;
    let days = cacheGet<unknown[]>(key);
    if (!days) {
      const dates = Array.from({ length: DAYS }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
      const found = await Promise.all(dates.map(async (date) => {
        const [w] = await fetchOpenMeteo([{ lat: first.latitude, lng: first.longitude }], date);
        return w && {
          date, temp_min: w.tempMinC, temp_max: w.tempMaxC, weather_code: w.weatherCode,
          rain_mm: w.precipMm, rain_chance: w.precipProb, gusts_kmh: w.gustsKmh, sunrise: w.sunrise, sunset: w.sunset,
        };
      }));
      days = found.filter((d) => d !== null);
      cacheSet(key, days, CACHE_SECONDS);
    }
    return NextResponse.json(successResponse({ place: first.name, days }));
  } catch (err) {
    console.error("[GET /api/trips/public/:id/weather]", err);
    return NextResponse.json(errorResponse("Forecast unavailable", "WEATHER_ERROR"), { status: 502 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
