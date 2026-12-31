// src/pages/RouteGenerator.tsx — build a route yourself, and review/save any route.
// Steps: 1 region (+ optional start point) → 2 pick places on a map/list → 3 review & save.
// From step 2 the picks are built either by the trip agents (Smart Build, streamed live) or by
// shortest distance. Smart Build / the free-text planner also land directly on step 3.

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, streamSmartBuild, toast, type POI, type Region } from '../api';
import { useRegions } from '../hooks/useLocations';
import { useTripBucket } from '../context/TripBucketContext';
import { useAgentRun } from '../hooks/useAgentRun';
import { readSession, useKeptOnlyOnBack, writeSession } from '../hooks/useSessionState';
import { SMART_BUILD_AGENTS } from '../utils/agents';
import RouteReview, { type RouteDetails } from '../components/RouteReview';
import StylePicker from '../components/StylePicker';
import RouteGeneratingOverlay from '../components/RouteGeneratingOverlay';
import RegionStep from '../components/route-builder/RegionStep';
import PlacesStep, { SMART_BUILD_MAX } from '../components/route-builder/PlacesStep';
import { planDeparture, buildSchedule, haversineKm as haversineLatLng, routeDistanceKm, type PlanMeta } from '../utils/routeSchedule';
import { defaultTripSchedule } from '../utils/aiRoutePlanner';
import { frameToSave } from '../utils/savedTrip';
import { joinStyles } from '../utils/tripStyles';
import { ROUTE_DESC_MAX } from '../utils/validation';
import type { LatLng } from '../utils/types';
import { Check, ChevronRight, Route, X } from 'lucide-react';

/** The agents' own words about the day: where the description starts from. */
const planText = (plan: PlanMeta | null | undefined): string => (plan?.overview || plan?.route_description || '').trim();

/** Places per region request (the API caps a page at 100) and how many pages to load at most. */
const PLACES_PAGE = 100;
const PLACES_MAX_PAGES = 6; // the largest region (Negev) has ~480 places

interface SmartBuildResult {
  stops: Array<{ poi_id: string }>;
  total_distance_km?: number;
  smart_plan?: PlanMeta;
  warnings?: string[];
  safety_footer?: string;
}

function haversineKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  return haversineLatLng({ lat: a.latitude, lng: a.longitude }, { lat: b.latitude, lng: b.longitude });
}

function optimizeRoute(pois: POI[], startPoint?: LatLng | null): POI[] {
  if (pois.length <= 1) return pois;

  const remaining = [...pois];
  let firstIdx = 0;

  if (startPoint) {
    let minDist = Infinity;
    remaining.forEach((p, i) => {
      const d = haversineKm({ latitude: startPoint.lat, longitude: startPoint.lng }, p);
      if (d < minDist) { minDist = d; firstIdx = i; }
    });
  }

  const result = [remaining.splice(firstIdx, 1)[0]];

  while (remaining.length > 0) {
    const last = result[result.length - 1];
    let nearestIdx = 0;
    let nearestDist = Infinity;
    remaining.forEach((p, i) => {
      const d = haversineKm(last, p);
      if (d < nearestDist) { nearestDist = d; nearestIdx = i; }
    });
    result.push(remaining.splice(nearestIdx, 1)[0]);
  }

  return result;
}


type Step = 'region' | 'pois' | 'route';

/**
 * The route step, kept for this tab: opening a stop's place page and pressing back returns to the
 * same route (order, plan, name, details, start). Cleared once it's saved or published.
 */
const ROUTE_KEY = 'routeGenerator.route';
interface RouteSnapshot {
  optimized: POI[]; plan: PlanMeta | null; planDistanceKm: number | null; warnings: string[]; safetyFooter: string | null;
  routeName: string; description: string; details: RouteDetails; startPoint: LatLng | null; startLabel: string; dayStart: string; region: Region | null;
}

export default function RouteGenerator() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const routerLocation = useLocation();
  // The picked region is kept in the URL (?region=<id>): opening a place's page and coming back
  // returns to that region's places instead of step 1.
  const [searchParams, setSearchParams] = useSearchParams();

  useKeptOnlyOnBack('routeGenerator.');
  const [snap] = useState(() => readSession<RouteSnapshot>(ROUTE_KEY));
  const [step, setStep] = useState<Step>(snap?.optimized.length ? 'route' : 'region');
  const { data: regions = [] } = useRegions();
  const [selectedRegion, setSelectedRegion] = useState<Region | null>(snap?.region ?? null);
  const [pois, setPois] = useState<POI[]>([]);
  // Picks live in the shared trip bucket: places added in Explore / the map show up here, and back.
  const { items: bucketItems, addPoi, removePoi, hasPoi, clearBucket } = useTripBucket();
  const selectedPois = useMemo(() => bucketItems.map(i => i.poi), [bucketItems]);
  const [optimized, setOptimized] = useState<POI[]>(snap?.optimized ?? []);
  const [routeName, setRouteName] = useState(snap?.routeName ?? '');
  // One text for the review page, saving and publishing.
  const [description, setDescription] = useState(snap?.description ?? '');
  const [loadingPois, setLoadingPois] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishPOI, setPublishPOI] = useState('');
  const [publishStops, setPublishStops] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Stored as Hebrew labels, same as the AI planner saves them.
  const [details, setDetails] = useState<RouteDetails>(snap?.details ?? { tripType: 'משפחה', tripStyles: ['טבע'], tripDifficulty: 'בינוני' });
  // The trip agents' plan when the route came from Smart Build / the free-text planner.
  const [plan, setPlan] = useState<PlanMeta | null>(snap?.plan ?? null);
  const [planDistanceKm, setPlanDistanceKm] = useState<number | null>(snap?.planDistanceKm ?? null);
  const [warnings, setWarnings] = useState<string[]>(snap?.warnings ?? []);
  const [safetyFooter, setSafetyFooter] = useState<string | null>(snap?.safetyFooter ?? null);

  // When the user leaves: the one source for every time of the route. Opens at a time that hasn't
  // passed (09:00 in the morning, else the next quarter hour); an agents' plan brings its own.
  const [dayStart, setDayStart] = useState(() => snap?.dayStart ?? defaultTripSchedule().startTime);
  const [startPoint, setStartPoint] = useState<LatLng | null>(snap?.startPoint ?? null);
  const [startLabel, setStartLabel] = useState(snap?.startLabel ?? 'המיקום שלכם');
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [loadingRegionId, setLoadingRegionId] = useState<number | null>(null);

  // Smart Build from the picked places: live agent progress in an overlay.
  const agents = useAgentRun(SMART_BUILD_AGENTS);
  const [building, setBuilding] = useState(false);
  const buildAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => buildAbortRef.current?.abort(), []);

  useEffect(() => {
    const state = routerLocation.state as {
      bucketPois?: POI[];
      userLocation?: { lat: number; lng: number } | null;
      alreadyOrdered?: boolean;
      /** The departure time picked in the bucket sheet. */
      dayStart?: string;
      /** Open the publish dialog right away (the agents' "פרסם לכולם"). */
      openPublish?: boolean;
      routeMeta?: {
        smart_plan?: PlanMeta;
        total_distance_km?: number;
        warnings?: string[];
        safety_footer?: string;
      };
    } | null;
    if (state?.bucketPois && state.bucketPois.length >= 2) {
      const incoming = state.bucketPois;
      const meta = state.routeMeta;
      setPlan(meta?.smart_plan ?? null);
      setDescription(planText(meta?.smart_plan));
      const leave = planDeparture(meta?.smart_plan) ?? state.dayStart;
      if (leave) setDayStart(leave);
      setPlanDistanceKm(typeof meta?.total_distance_km === 'number' ? meta.total_distance_km : null);
      setWarnings(meta?.warnings ?? []);
      setSafetyFooter(meta?.safety_footer ?? null);
      setRouteName(meta?.smart_plan?.route_title || `מסלול נבחר — ${new Date().toLocaleDateString('he-IL')}`);

      // An already-ordered route (the agents' schedule) keeps its order on every
      // path; the start point is still used for the map.
      const order = (sp: LatLng | null) =>
        state.alreadyOrdered ? [...incoming] : optimizeRoute([...incoming], sp);

      // If the user already set a start point in TripBucketSheet, use it
      // directly — no need to request GPS again.
      if (state.userLocation) {
        const sp: LatLng = { lat: state.userLocation.lat, lng: state.userLocation.lng };
        setStartPoint(sp);
        setOptimized(order(sp));
      } else if (navigator.geolocation) {
        // Fallback: no location from sheet — try GPS as before. An ordered route
        // doesn't need the fix, so show it now (publish works while GPS is pending).
        if (state.alreadyOrdered) setOptimized([...incoming]);
        navigator.geolocation.getCurrentPosition(
          pos => {
            const sp = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setStartPoint(sp);
            setOptimized(order(sp));
          },
          () => { setOptimized(order(null)); },
          { timeout: 5000, enableHighAccuracy: false }
        );
      } else {
        setOptimized(order(null));
      }

      setStep('route');
      if (state.openPublish) {
        setShowPublishModal(true);
      }
      globalThis.history.replaceState({}, '');
    }
     
  }, [routerLocation.state]);

  const requestGeolocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError('הדפדפן שלך אינו תומך באיתור מיקום');
      return;
    }
    setGeoLoading(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setStartPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStartLabel('המיקום שלכם');
        setGeoLoading(false);
      },
      () => {
        setGeoError('לא ניתן לקבל מיקום — אנא בדוק הרשאות');
        setGeoLoading(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const pickStartPoint = (point: LatLng, label: string) => {
    setStartPoint(point);
    setStartLabel(label);
    setGeoError('');
  };

  const clearStartPoint = () => {
    setStartPoint(null);
    setGeoError('');
  };

  const backToRegions = useCallback(() => {
    setStep('region');
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  const selectRegion = useCallback(async (region: Region) => {
    setLoadingRegionId(region.id);
    setLoadingPois(true);
    try {
      const all: POI[] = [];
      for (let page = 0; page < PLACES_MAX_PAGES; page++) {
        const batch = await api.locations.list({ region: region.name, limit: PLACES_PAGE, offset: page * PLACES_PAGE });
        all.push(...batch);
        if (batch.length < PLACES_PAGE) break;
      }
      // Picks from other regions stay in the bucket: they're part of the route too.
      setSelectedRegion(region);
      setPois(all);
      setStep('pois');
      setSearchParams({ region: String(region.id) }, { replace: true });
      globalThis.scrollTo({ top: 0 });
    } catch (e) {
      console.error('Loading places failed:', e);
      toast.error('לא הצלחנו לטעון את המקומות באזור. נסו שוב.');
    } finally {
      setLoadingPois(false);
      setLoadingRegionId(null);
    }
  }, [setSearchParams]);

  // Back from a place's page (or a shared link): reopen the region from the URL.
  const regionParam = searchParams.get('region');
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || !regionParam || step !== 'region' || regions.length === 0) return;
    restoredRef.current = true;
    const region = regions.find(r => String(r.id) === regionParam);
    if (region) selectRegion(region);
  }, [regionParam, regions, step, selectRegion]);

  const togglePOI = useCallback((poi: POI) => {
    if (hasPoi(poi.id)) removePoi(poi.id); else addPoi(poi);
  }, [hasPoi, addPoi, removePoi]);

  /** A rebuilt route: a new text from the agents replaces their old one, never what the user wrote. */
  const startDescription = useCallback((next: PlanMeta | null | undefined) => {
    const old = planText(plan);
    setDescription(prev => (prev.trim() && prev.trim() !== old ? prev : planText(next)));
  }, [plan]);

  const handleOptimize = useCallback(() => {
    const opt = optimizeRoute([...selectedPois], startPoint);
    setOptimized(opt);
    startDescription(null);
    setPlan(null);
    setPlanDistanceKm(null);
    setWarnings([]);
    setSafetyFooter(null);
    setRouteName(`מסלול ב${selectedRegion?.name || ''} — ${new Date().toLocaleDateString('he-IL')}`);
    setStep('route');
    globalThis.scrollTo({ top: 0 });
  }, [selectedPois, startPoint, selectedRegion?.name, startDescription]);

  const handleBuildSmart = useCallback(async () => {
    if (selectedPois.length < 2 || selectedPois.length > SMART_BUILD_MAX || building) return;
    buildAbortRef.current?.abort();
    const controller = new AbortController();
    buildAbortRef.current = controller;
    setBuilding(true);
    agents.reset();
    try {
      const data = await streamSmartBuild<SmartBuildResult>(selectedPois.map(p => p.id), startPoint, dayStart, agents.onStep, controller.signal);
      const byId = new Map(selectedPois.map(p => [p.id, p]));
      const ordered = data.stops.map(s => byId.get(String(s.poi_id))).filter((p): p is POI => !!p);
      setOptimized(ordered);
      startDescription(data.smart_plan);
      setPlan(data.smart_plan ?? null);
      setPlanDistanceKm(typeof data.total_distance_km === 'number' ? data.total_distance_km : null);
      setWarnings(data.warnings ?? []);
      setSafetyFooter(data.safety_footer ?? null);
      setRouteName(data.smart_plan?.route_title || `מסלול ב${selectedRegion?.name || ''}`);
      setStep('route');
      globalThis.scrollTo({ top: 0 });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      console.error('Smart Build failed:', e);
      toast.error((e as Error)?.message || 'הבנייה החכמה נכשלה. נסו שוב או בנו לפי מרחק.');
    } finally {
      if (buildAbortRef.current === controller) buildAbortRef.current = null;
      agents.stop();
      setBuilding(false);
    }
  }, [selectedPois, startPoint, dayStart, selectedRegion?.name, building, agents, startDescription]);

  // Keep the route step for this tab (see ROUTE_KEY); `done` once it's saved or published.
  const doneRef = useRef(false);
  useEffect(() => {
    const keep = !doneRef.current && step === 'route' && optimized.length > 0;
    writeSession(ROUTE_KEY, keep ? {
      optimized, plan, planDistanceKm, warnings, safetyFooter, routeName, description, details, startPoint, startLabel, dayStart, region: selectedRegion,
    } satisfies RouteSnapshot : null);
  }, [step, optimized, plan, planDistanceKm, warnings, safetyFooter, routeName, description, details, startPoint, startLabel, dayStart, selectedRegion]);
  const finishRoute = () => { doneRef.current = true; writeSession(ROUTE_KEY, null); };

  /** "Edit the places": back to the region's places (loaded again after the route came back). */
  const editPlaces = () => {
    if (!selectedRegion) return;
    if (pois.length) setStep('pois'); else void selectRegion(selectedRegion);
  };
  const schedule = useMemo(() => buildSchedule(optimized, plan, startPoint, dayStart), [optimized, plan, startPoint, dayStart]);
  // Includes the leg from the start point, like the drive minutes; null when a stop has no coordinates.
  const dist = useMemo(
    () => (schedule.planned && planDistanceKm !== null ? planDistanceKm : routeDistanceKm(optimized, startPoint)),
    [schedule.planned, planDistanceKm, optimized, startPoint],
  );
  const regionName = selectedRegion?.name || optimized[0]?.region || '';

  // Places already in the bucket (e.g. from Explore): offer to continue in the region most of them are in.
  const bucketRegion = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of selectedPois) if (p.region) counts.set(p.region, (counts.get(p.region) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return regions.find(r => r.name === top) ?? null;
  }, [selectedPois, regions]);

  /** The route as it is saved: details, planned schedule, tips. Shared by save and publish. */
  const buildRoutePayload = () => {
    return {
      name: routeName.trim(),
      // Marks the route as AI-planned; the server checks that it really is one of this user's plans.
      ai_run_id: schedule.planned ? plan?.ai_run_id : undefined,
      description: description.trim() || undefined,
      why: schedule.planned ? (plan?.why || null) : null,
      region: regionName || undefined,
      total_duration_hours: Math.round((schedule.totalMinutes / 60) * 10) / 10,
      total_distance_km: dist === null ? undefined : Math.round(dist * 10) / 10,
      difficulty: details.tripDifficulty,
      group_type: details.tripType,
      style: joinStyles(details.tripStyles),
      stops: schedule.stops.map((st, i) => ({
        poi_name: st.poi.name,
        location_id: Number.parseInt(st.poi.id, 10),
        arrival_time: st.arrival,
        duration_minutes: st.durationMinutes,
        smart_insight: st.tip ?? undefined,
        reason: st.reason,
        order_index: i,
      })),
    };
  };

  const handleSave = async () => {
    if (!schedule.stops.length) return;
    setSaving(true);
    try {
      const saved = await api.trips.create({
        ...buildRoutePayload(),
        // Where and when the day starts, so the saved trip says the same as this page (never published).
        day_frame: frameToSave(startPoint ? { ...startPoint, label: startLabel || 'נקודת ההתחלה', time: schedule.startTime } : undefined, undefined),
      });
      if (selectedRegion) clearBucket(); // built here from the bucket: the picks are a saved route now
      finishRoute();
      navigate(`/TripDetail?id=${saved.id}`);
    } catch (e) {
      console.error('Saving the route failed:', e);
      toast.error('שמירת המסלול נכשלה. נסו שוב.');
      setSaving(false);
    }
  };

  const removeStop = (id: string) => {
    setOptimized(prev => prev.filter(p => p.id !== id));
    removePoi(id);
  };

  const handlePublish = async () => {
    if (!schedule.stops.length) return;
    setPublishing(true);
    try {
      const { name, description: text, ...route } = buildRoutePayload();
      const byAgents = text === planText(plan);
      const publicTrip = await api.publicTrips.create({
        ...route,
        title: name,
        // The agents' text as it is, or the user's own words (shown as "from the creator").
        description: byAgents ? text : undefined,
        is_public: true,
        user_description: byAgents ? undefined : text,
        points_of_interest: publishPOI.trim() || undefined,
        recommended_stops: publishStops.trim() || undefined,
      });
      // The community feed is cached: drop it so the new route is there on the way back.
      queryClient.invalidateQueries({ queryKey: ['publicTrips'] });
      if (selectedRegion) clearBucket();
      setShowPublishModal(false);
      finishRoute();
      // The builder is done: swap it for the community list in history, then open the
      // new route. "Back" from the route now lands on the community, not the builder.
      navigate('/trips', { replace: true });
      navigate(`/trips/${publicTrip.id}`);
    } catch (e) {
      console.error('Publishing the route failed:', e);
      toast.error('פרסום המסלול נכשל. נסו שוב.');
      setPublishing(false);
    }
  };


  return (
    <div style={{ background: '#f0f4f3', minHeight: '100vh', direction: 'rtl' }}>

      {/* Header + steps: one white bar, kept in the same column as the content. */}
      <div style={{ background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', borderBottom: '1px solid #e2e8f0' }}>
        <div className="wide-on-desktop" style={{ maxWidth: 600, margin: '0 auto', padding: '14px 16px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" aria-label="חזרה"
              onClick={() => { if (step === 'pois') backToRegions(); else if (step === 'route' && selectedRegion) editPlaces(); else navigate(-1); }}
              style={{ background: '#f1f5f9', border: 'none', cursor: 'pointer', width: 36, height: 36, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ChevronRight size={20} color="#1a2e2a" aria-hidden="true" />
            </button>
            <div style={{ flex: 1, textAlign: 'right', minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#1a2e2a', lineHeight: 1.2 }}>{step === 'route' ? 'המסלול שלך' : 'בנה מסלול בעצמך'}</div>
              <div style={{ fontSize: 12, color: '#64748b' }}>{step === 'route' ? 'בדקו, תנו שם ושמרו' : 'בוחרים מקומות, ואנחנו מסדרים את היום'}</div>
            </div>
          </div>

          {/* Step indicator */}
          <ol aria-label="שלבים" style={{ listStyle: 'none', margin: '14px 0 0', padding: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            {(['region', 'pois', 'route'] as Step[]).map((s, i) => {
              const labels = ['אזור', 'אתרים', 'מסלול'];
              const done = (step === 'pois' && i === 0) || step === 'route';
              const active = step === s;
              return (
                <li key={s} aria-current={active ? 'step' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 6, flex: i < 2 ? 1 : 'none' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span style={{
                      width: 24, height: 24, borderRadius: '50%',
                      background: done || active ? '#0d9e6e' : '#e2e8f0',
                      color: done || active ? '#fff' : '#94a3b8',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12, fontWeight: 800,
                    }}>
                      {done ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : i + 1}
                    </span>
                    <span style={{ fontSize: 13, fontWeight: active ? 800 : 600, color: active ? '#0d9e6e' : done ? '#1a2e2a' : '#94a3b8' }}>{labels[i]}</span>
                  </span>
                  {i < 2 && <span aria-hidden="true" style={{ flex: 1, height: 2, borderRadius: 2, background: done ? '#0d9e6e' : '#e2e8f0' }} />}
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <div className="wide-on-desktop" style={{ maxWidth: 600, margin: '0 auto', padding: '20px 16px', paddingBottom: 100 }}>

        {/* ── Step 1: Region ─────────────────────────────────────────────────── */}
        {step === 'region' && (
          <RegionStep
            regions={regions}
            start={startPoint}
            startLabel={startLabel}
            geoLoading={geoLoading}
            geoError={geoError}
            loadingRegionId={loadingRegionId}
            onLocate={requestGeolocation}
            onPickStart={pickStartPoint}
            onClearStart={clearStartPoint}
            onSelect={selectRegion}
            picked={selectedPois}
            pickedRegion={bucketRegion}
          />
        )}

        {/* ── Step 2: Pick places ────────────────────────────────────────────── */}
        {step === 'pois' && (
          <PlacesStep
            region={selectedRegion}
            places={pois}
            loading={loadingPois}
            picked={selectedPois}
            start={startPoint}
            dayStart={dayStart}
            onDayStart={setDayStart}
            onToggle={togglePOI}
            onClear={clearBucket}
            onChangeRegion={backToRegions}
            onOpenPlace={p => navigate(`/POIDetail?id=${p.id}`)}
            onBuildSmart={handleBuildSmart}
            onBuildDistance={handleOptimize}
          />
        )}

        {/* ── Step 3: Review & save ───────────────────────────────────────────── */}
        {step === 'route' && (
          <RouteReview
            schedule={schedule}
            start={startPoint}
            description={description}
            onDescription={setDescription}
            why={schedule.planned ? (plan?.why || null) : null}
            warnings={warnings}
            safetyFooter={safetyFooter}
            distanceKm={dist}
            startTimeEdit={schedule.planned ? undefined : { value: dayStart, onChange: setDayStart }}
            routeName={routeName}
            onRouteName={setRouteName}
            details={details}
            onDetails={setDetails}
            onRemove={!schedule.planned && optimized.length > 2 ? removeStop : undefined}
            onEdit={selectedRegion ? editPlaces : undefined}
            onOpenPlace={id => navigate(`/POIDetail?id=${id}`)}
            saving={saving}
            onSave={handleSave}
            onPublish={() => setShowPublishModal(true)}
          />
        )}
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      {building && (
        <RouteGeneratingOverlay
          phase="planning"
          keys={agents.visible}
          state={agents.state}
          startedAt={agents.startedAt}
          title="הסוכנים מסדרים את המקומות שבחרת"
          onCancel={() => buildAbortRef.current?.abort()}
        />
      )}

      {/* ── Publish Modal ───────────────────────────────────────────── */}
      {showPublishModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', direction: 'rtl', padding: 16 }}>
          <button type="button" aria-label="סגור" onClick={() => setShowPublishModal(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', border: 'none', cursor: 'default', padding: 0 }} />
          <div style={{ background: '#fff', borderRadius: 20, width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 24px 64px rgba(0,0,0,0.25)', position: 'relative', zIndex: 1 }}>

            {/* Header */}
            <div style={{ padding: '20px 22px 16px', borderBottom: '1px solid #f1f5f9', position: 'sticky', top: 0, background: '#fff', zIndex: 10, borderRadius: '20px 20px 0 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 18, color: '#0f172a' }}>פרסם מסלול ציבורי</div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>הוסף פרטים שיעזרו למטיילים אחרים</div>
                </div>
                <button type="button" onClick={() => setShowPublishModal(false)} aria-label="סגור" style={{ border: 'none', background: '#f1f5f9', borderRadius: '50%', width: 36, height: 36, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}><X size={18} aria-hidden="true" /></button>
              </div>
            </div>

            <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 20 }}>

              {/* Route name preview */}
              <div style={{ background: 'linear-gradient(135deg, #f0fdf4, #dcfce7)', borderRadius: 14, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: '#0d9e6e', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Route size={22} color="#fff" aria-hidden="true" /></div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15, color: '#0f172a' }}>{routeName || `מסלול ב${regionName}`}</div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{optimized.length} עצירות · {regionName}</div>
                </div>
              </div>

              {/* Description */}
              <div>
                <label htmlFor="rg-pub-desc" style={{ fontWeight: 700, fontSize: 14, color: '#374151', display: 'block', marginBottom: 8 }}>
                  תיאור המסלול <span style={{ fontWeight: 400, color: '#64748b' }}>(מה מיוחד? למי מתאים?)</span>
                </label>
                <textarea
                  id="rg-pub-desc"
                  value={description}
                  maxLength={ROUTE_DESC_MAX}
                  onChange={e => setDescription(e.target.value)}
                  rows={4}
                  placeholder="ספר על המסלול — מה מיוחד בו, מה הכי שווה לראות, מתי כדאי לבוא..."
                  style={{ width: '100%', padding: '12px 14px', border: '1.5px solid #e2e8f0', borderRadius: 14, fontSize: 14, fontFamily: 'Heebo, sans-serif', resize: 'none', outline: 'none', boxSizing: 'border-box', lineHeight: 1.65, transition: 'border-color 0.2s' }}
                  onFocus={e => e.currentTarget.style.borderColor = '#7c3aed'}
                  onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'}
                />
              </div>

              <StylePicker styles={details.tripStyles} onChange={tripStyles => setDetails(d => ({ ...d, tripStyles }))} />

              {/* Points of interest */}
              <div>
                <label htmlFor="rg-pub-poi" style={{ fontWeight: 700, fontSize: 14, color: '#374151', display: 'block', marginBottom: 8 }}>
                  נקודות עניין מיוחדות <span style={{ fontWeight: 400, color: '#64748b' }}>(אטרקציות שכדאי לשים לב)</span>
                </label>
                <textarea
                  id="rg-pub-poi"
                  value={publishPOI}
                  onChange={e => setPublishPOI(e.target.value)}
                  rows={3}
                  placeholder="לדוגמה: מפל מדהים ב-100 מטר מהכניסה, נקודת תצפית לשקיעה, עץ עתיק בן 500 שנה..."
                  style={{ width: '100%', padding: '12px 14px', border: '1.5px solid #e2e8f0', borderRadius: 14, fontSize: 14, fontFamily: 'Heebo, sans-serif', resize: 'none', outline: 'none', boxSizing: 'border-box', lineHeight: 1.65, transition: 'border-color 0.2s' }}
                  onFocus={e => e.currentTarget.style.borderColor = '#7c3aed'}
                  onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'}
                />
              </div>

              {/* Recommended stops */}
              <div>
                <label htmlFor="rg-pub-stops" style={{ fontWeight: 700, fontSize: 14, color: '#374151', display: 'block', marginBottom: 8 }}>
                  עצירות מומלצות <span style={{ fontWeight: 400, color: '#64748b' }}>(היכן כדאי להתעכב?)</span>
                </label>
                <textarea
                  id="rg-pub-stops"
                  value={publishStops}
                  onChange={e => setPublishStops(e.target.value)}
                  rows={3}
                  placeholder="לדוגמה: כדאי לעצור 30 דק' ליד הנחל, לאכול ליד הפינה הירוקה בכניסה, לנוח בצל העצים בקילומטר ה-3..."
                  style={{ width: '100%', padding: '12px 14px', border: '1.5px solid #e2e8f0', borderRadius: 14, fontSize: 14, fontFamily: 'Heebo, sans-serif', resize: 'none', outline: 'none', boxSizing: 'border-box', lineHeight: 1.65, transition: 'border-color 0.2s' }}
                  onFocus={e => e.currentTarget.style.borderColor = '#7c3aed'}
                  onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'}
                />
              </div>

              {/* Stops preview */}
              <div style={{ background: '#f8fafc', borderRadius: 14, padding: '14px 16px' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 10 }}>עצירות במסלול</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {optimized.map((p, i) => (
                    <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#0d9e6e', color: '#fff', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</div>
                      <div style={{ fontSize: 13, color: '#374151', fontWeight: 600 }}>{p.name}</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginRight: 'auto' }}>{p.category}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action buttons */}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setShowPublishModal(false)} style={{ flex: 1, padding: '13px', borderRadius: 14, border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}>ביטול</button>
                <button onClick={handlePublish} disabled={publishing}
                  style={{ flex: 2, padding: '13px', borderRadius: 14, border: 'none', background: publishing ? '#94a3b8' : 'linear-gradient(135deg, #7c3aed, #6d28d9)', color: '#fff', fontWeight: 800, cursor: publishing ? 'default' : 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14, transition: 'all 0.2s' }}>
                  {publishing ? 'מפרסם...' : 'פרסם מסלול'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}