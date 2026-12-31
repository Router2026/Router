import React from 'react';
// src/hooks/useLocations.ts  ← NEW FILE
// Centralised React Query hooks — all pages read from the same cache.
// Home, Explore, MapView, POIDetail all share one copy of each query.

import { useQuery } from '@tanstack/react-query';
import { api, GET_TIMEOUT_MS, timeoutSignal, type POI, type NearbyPOI, type Region } from '../api';

// ── Stable query-key factory ──────────────────────────────────────────────────

export const locationKeys = {
    all: () => ['locations'] as const,
    lists: () => [...locationKeys.all(), 'list'] as const,
    list: (p: Record<string, unknown>) => [...locationKeys.lists(), p] as const,
    detail: (id: string | number) => [...locationKeys.all(), 'detail', String(id)] as const,
    nearby: (id: string | number) => [...locationKeys.all(), 'nearby', String(id)] as const,
    featured: () => [...locationKeys.all(), 'featured'] as const,
    meta: () => [...locationKeys.all(), 'meta'] as const,
    regions: () => ['regions'] as const,
};

// ── Shared regions (used by MapView + Explore) ────────────────────────────────

export function useRegions() {
    return useQuery<Region[]>({
        queryKey: locationKeys.regions(),
        queryFn: () => api.regions.list(),
        staleTime: 60 * 60 * 1000,         // regions change almost never
        gcTime: 24 * 60 * 60 * 1000,
    });
}

// ── Flat POI list scoped to one region (MapView) ──────────────────────────────

/** Places per request (the API's page cap), the top rated first. */
export const REGION_PAGE = 100;
const REGION_MAX_PAGES = 10; // the largest region (Negev) has ~480 places

/**
 * Every place in a region. The first page shows at once; the others are added when they are all in.
 * `rest`: 'loading' while they come, 'missing' when they failed (the first page still shows).
 */
export function useLocationsByRegion(regionName: string | null) {
    const first = useQuery<POI[]>({
        queryKey: locationKeys.list({ region: regionName }),
        queryFn: () => api.locations.list({ region: regionName!, limit: REGION_PAGE }),
        enabled: !!regionName,
        staleTime: 5 * 60 * 1000,
    });
    const more = (first.data?.length ?? 0) >= REGION_PAGE;
    const others = useQuery<POI[]>({
        queryKey: locationKeys.list({ region: regionName, after: REGION_PAGE }),
        queryFn: async () => {
            const all: POI[] = [];
            for (let page = 1; page < REGION_MAX_PAGES; page++) {
                const batch = await api.locations.list({ region: regionName!, limit: REGION_PAGE, offset: page * REGION_PAGE });
                all.push(...batch);
                if (batch.length < REGION_PAGE) break;
            }
            return all;
        },
        enabled: !!regionName && more,
        staleTime: 5 * 60 * 1000,
    });
    const data = React.useMemo(() => {
        if (!first.data || !more || !others.data) return first.data;
        const seen = new Set(first.data.map(p => p.id));
        return [...first.data, ...others.data.filter(p => !seen.has(p.id) && seen.add(p.id))];
    }, [first.data, more, others.data]);
    const rest: 'none' | 'loading' | 'missing' = !more || others.data ? 'none' : others.isError ? 'missing' : 'loading';
    return {
        data, rest, isLoading: first.isLoading, isError: first.isError, isSuccess: first.isSuccess, fetchStatus: first.fetchStatus,
        refetch: first.refetch, refetchRest: others.refetch,
    };
}

// ── Places around a point (MapView, "around me") ──────────────────────────────

export const AROUND_ME_KM = 25;
export const AROUND_ME_LIMIT = 100;

/** Rounded to about 1 km: enough to know what's around, and the exact position stays on the device. */
export function usePlacesAround(point: { lat: number; lng: number } | null) {
    const lat = point && Math.round(point.lat * 100) / 100;
    const lng = point && Math.round(point.lng * 100) / 100;
    return useQuery<NearbyPOI[]>({
        queryKey: ['locations', 'around', lat, lng],
        queryFn: () => api.locations.getNearbyUser(lat!, lng!, AROUND_ME_LIMIT, AROUND_ME_KM * 1000),
        enabled: !!point,
        staleTime: 5 * 60 * 1000,
    });
}

// ── Single POI detail (POIDetail page) ───────────────────────────────────────

export function useLocation(id: string | number | null) {
    return useQuery<POI>({
        queryKey: locationKeys.detail(id ?? ''),
        queryFn: () => api.locations.get(String(id!)),
        enabled: !!id,
        staleTime: 10 * 60 * 1000,
    });
}

// ── Nearby POIs (POIDetail sidebar) ──────────────────────────────────────────

export function useNearbyLocations(id: string | number | null, limit = 6) {
    return useQuery<NearbyPOI[]>({
        queryKey: locationKeys.nearby(id ?? ''),
        queryFn: () => api.locations.getNearby(id!, limit),
        enabled: !!id,
        staleTime: 10 * 60 * 1000,
    });
}

// ── Featured POIs (Home page hero section) ────────────────────────────────────

export function useFeaturedLocations(limit = 10) {
    return useQuery<POI[]>({
        queryKey: locationKeys.featured(),
        queryFn: () => api.locations.getFeatured(limit),
        staleTime: 15 * 60 * 1000,
    });
}

// ── Nearby POIs by GPS coords (Home page "Near You" section) ──────────────────
// Uses a two-step approach: first get the user's coordinates via the Geolocation
// API (stored in React state), then enable the query once coords are available.
// The query key includes rounded coords (0.01° ≈ 1 km) so nearby results are
// shared between navigations that start from roughly the same spot.

export function useNearbyUserLocations(limit = 10, radius = 30000) {
    const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null);
    const [geoError, setGeoError] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!navigator.geolocation) {
            setGeoError('מיקום אינו נתמך בדפדפן זה');
            return;
        }
        navigator.geolocation.getCurrentPosition(
            pos => setCoords({
                // Round to 2 decimal places (~1 km) so the cache key is stable
                // across minor GPS jitter between navigations.
                lat: Math.round(pos.coords.latitude * 100) / 100,
                lng: Math.round(pos.coords.longitude * 100) / 100,
            }),
            () => setGeoError('לא אושרה גישה למיקום'),
            { timeout: 8000, maximumAge: 60_000 },
        );
    }, []); // runs once per mount — coords persist in React Query cache afterwards

    const query = useQuery<NearbyPOI[]>({
        queryKey: ['locations', 'nearbyUser', coords, limit, radius],
        queryFn: () => api.locations.getNearbyUser(coords!.lat, coords!.lng, limit, radius),
        enabled: !!coords,
        staleTime: 5 * 60 * 1000,   // 5 min — user probably hasn't moved far
        gcTime: 15 * 60 * 1000,
    });

    return { ...query, geoError };
}

// ── Filter meta: categories + difficulties for dropdowns ──────────────────────

interface LocationMeta { categories: string[]; difficulties: string[]; total_count: number; }

export function useLocationMeta() {
    return useQuery<LocationMeta>({
        queryKey: locationKeys.meta(),
        queryFn: async () => {
            const res = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/locations/meta`, { signal: timeoutSignal(GET_TIMEOUT_MS) });
            // Throw so React Query retries, rather than caching an empty answer for an hour
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const json = await res.json();
            return json.data as LocationMeta;
        },
        staleTime: 60 * 60 * 1000,
        gcTime: 24 * 60 * 60 * 1000,
    });
}