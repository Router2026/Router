/* eslint-disable @typescript-eslint/no-explicit-any */
// src/pages/TripDetail.tsx — UPDATED
// Feature 9: Share trip button.
// Feature: Google Maps-style photo markers on map.

import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import RouteMap from "../components/RouteMap";
import { stayText } from "../utils/stayText";
import DayEdge from "../components/DayEdge";
import { frameTexts } from "../utils/savedTrip";
import StopPopup from "../components/StopPopup";
import { fromMinutes, googleMapsRouteUrl, toMinutes } from "../utils/routeSchedule";
import { api } from "../api";
import DayActions from "../components/DayActions";
import TripDayAlerts from "../components/TripDayAlerts";
import { tripPacking, wazeUrl } from "../utils/dayShare";
import { localDate } from "../utils/liveTrip";
import TripCollabPanel from "../components/TripCollabPanel";
import TripConditions from "../components/TripConditions";
import { useAuth } from "../context/AuthContext";
import { getSavedTrip, isTripSaved, refreshSavedTrip, removeSavedTrip, saveTripOffline } from "../utils/offlineTrips";
import { toast } from "sonner";
import Glyph from '../components/Glyph';
import { shareLink, tripShareUrl } from "../utils/share";
import { askConfirm } from '../utils/confirm';
import { ArrowRight, Flag, House, Navigation, Pencil, Pin } from 'lucide-react';
import { ROUTE_NAME_MAX, routeNameError } from '../utils/validation';
import PageSkeleton from '../components/PageSkeleton';
import LoadError from '../components/LoadError';
import { isMissing } from '../utils/loadError';

// ── Share icon helper ─────────────────────────────────────────────────────────

function getShareIcon(sharing: boolean, shared: boolean) {
  if (sharing) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0d9e6e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: "spin 1s linear infinite" }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
    );
  }
  if (shared) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0d9e6e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" /></svg>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function TripDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tripId = searchParams.get("id") || "";
  /** The key from a shared link (?s=…): opens the trip for people outside it. */
  const linkKey = searchParams.get("s");
  const [trip, setTrip] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  const [activeStop, setActiveStop] = useState<string | number | null>(null);
  /** Bumped on every focus, so tapping the same stop again reopens its map popup. */
  const [focusSeq, setFocusSeq] = useState(0);
  const mapBox = useRef<HTMLDivElement>(null);
  /** A stop card was tapped: show it on the map with its popup. */
  const focusStop = (key: string | number) => {
    setActiveStop(key);
    setFocusSeq(n => n + 1);
    mapBox.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  /** Showing the copy saved on this device because the server could not be reached. */
  const [fromOffline, setFromOffline] = useState<string | null>(null);
  /** Bumped when a collaborator's suggestion is added, to reload the stops. */
  const [reloadKey, setReloadKey] = useState(0);
  const { user, isLoading: authLoading } = useAuth();
  const userId = user && !("isGuest" in user) ? Number(user.id) || null : null;
  const location = useLocation();
  /** Where "back" goes: a visitor from a shared link has no trips list to return to. */
  const backTo = userId ? "/MyTrips" : "/";
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savedOffline, setSavedOffline] = useState(() => isTripSaved(tripId));
  const [saveProgress, setSaveProgress] = useState<number | null>(null);
  const stopLocationIds = useMemo(
    () => new Set<number>((trip?.stops ?? []).map((s: { location_id?: number }) => Number(s.location_id)).filter(Boolean)),
    [trip],
  );

  useEffect(() => {
    if (!tripId) { setLoading(false); return; }
    api.trips.get(tripId, linkKey)
      .then(data => { setTrip(data); refreshSavedTrip(data); setLoading(false); })
      .catch((err) => {
        const saved = getSavedTrip(tripId);
        if (saved) {
          setTrip(saved.trip);
          setFromOffline(saved.savedAt);
          setLoading(false);
          return;
        }
        // Missing or private: "not found", never some other trip of the user's. No answer at all
        // and no saved copy: say that, with a retry.
        setLoadFailed(!isMissing(err));
        setLoading(false);
      });
  }, [tripId, linkKey, reloadKey]);

  const handleShare = () => {
    if (sharing || !tripId) return;
    const title = trip?.name || "מסלול ב־Router";
    // Only the trip's people get share_key from the server; they turn the link on.
    // Anyone else who opened a shared link just passes that same link on.
    const passOn = !userId || (!trip?.share_key && !!linkKey);
    if (passOn) { void shareLink({ title, url: tripShareUrl(tripId, linkKey) }); return; }
    setSharing(true);
    if (trip?.share_key) {
      // Open the share sheet first, inside the tap (see utils/share.ts); the server share runs alongside.
      void shareLink({ title, url: tripShareUrl(tripId, trip.share_key) });
    }
    api.trips.share(tripId)
      .then(result => {
        setShared(true);
        // A copy saved before share links had keys: the key arrives only now. Safari may refuse
        // the share sheet this late, and then shareLink copies the link instead.
        if (!trip?.share_key) void shareLink({ title, url: tripShareUrl(tripId, result.share_key) });
        setTrip((t: any) => t && ({ ...t, link_shared: true, share_key: result.share_key }));
      })
      .catch(err => {
        console.error("Share failed:", err);
        // Without the server share the link shows "not found" to whoever opens it.
        toast.error("לא הצלחנו לפתוח את המסלול לצפייה. נסו לשתף שוב.");
      })
      .finally(() => setSharing(false));
  };

  const [stopping, setStopping] = useState(false);
  const handleStopSharing = async () => {
    if (stopping || !tripId) return;
    if (!(await askConfirm({ title: 'להפסיק לשתף?', message: 'מי שקיבל את הקישור לא יוכל לפתוח את המסלול יותר.', confirmText: 'הפסקת שיתוף', danger: true }))) return;
    setStopping(true);
    api.trips.unshare(tripId)
      .then(({ share_key }) => {
        setTrip((t: any) => t && ({ ...t, link_shared: false, share_key }));
        setShared(false);
        toast.success("השיתוף הופסק. קישורים שנשלחו כבר לא נפתחים.");
      })
      .catch(() => toast.error("לא הצלחנו להפסיק את השיתוף. נסו שוב."))
      .finally(() => setStopping(false));
  };

  const handleOfflineToggle = async () => {
    if (saveProgress !== null || !trip) return;
    if (savedOffline) {
      removeSavedTrip(trip.id);
      setSavedOffline(false);
      toast.success("המסלול הוסר מהשמורים במכשיר");
      return;
    }
    setSaveProgress(0);
    try {
      await saveTripOffline(trip, (done, total) => setSaveProgress(Math.round((done / total) * 100)));
      setSavedOffline(true);
      toast.success("המסלול והמפה נשמרו – אפשר לפתוח גם בלי קליטה");
    } catch {
      toast.error("השמירה נכשלה. בדקו את החיבור ונסו שוב.");
    } finally {
      setSaveProgress(null);
    }
  };

  if (loading || authLoading) return <PageSkeleton />;

  if (!trip && loadFailed) return (
    <LoadError page message="המסלול לא נטען" onRetry={() => { setLoadFailed(false); setLoading(true); setReloadKey(k => k + 1); }} />
  );

  if (!trip) return (
    <div style={{ padding: 40, textAlign: "center", color: "#64748b" }}>
      <div style={{ fontSize: 40, marginBottom: 12 }}><Glyph e="🗺️" /></div>
      <div style={{ fontWeight: 700 }}>המסלול לא נמצא</div>
      {userId ? (
        <button onClick={() => navigate(backTo)}
          style={{ marginTop: 16, background: "#0d9e6e", color: "#fff", border: "none", borderRadius: 12, padding: "10px 24px", cursor: "pointer", fontFamily: "Heebo, sans-serif", fontWeight: 700 }}>
          חזרה למסלולים
        </button>
      ) : (
        <>
          {/* A private trip answers "not found" too: its owner or a member may just need to sign in. */}
          <div style={{ fontSize: 13, marginTop: 6 }}>אם המסלול שלכם או שהזמינו אתכם אליו, התחברו כדי לראות אותו.</div>
          <button onClick={() => navigate("/Login", { state: { from: location } })}
            style={{ marginTop: 16, background: "#0d9e6e", color: "#fff", border: "none", borderRadius: 12, padding: "10px 24px", cursor: "pointer", fontFamily: "Heebo, sans-serif", fontWeight: 700 }}>
            התחברות
          </button>
          <button onClick={() => navigate(backTo)}
            style={{ display: "block", margin: "10px auto 0", background: "none", color: "#0d9e6e", border: "none", cursor: "pointer", fontFamily: "Heebo, sans-serif", fontWeight: 700 }}>
            לדף הבית
          </button>
        </>
      )}
    </div>
  );

  const isOwner = userId != null && userId === trip.user_id && !fromOffline;
  const stopsWithCoords = (trip.stops || []).filter((s: any) => s.latitude && s.longitude);
  const departure = trip.day_frame?.departure ?? null;
  const arrival = trip.day_frame?.arrival ?? null;
  const frame = trip.day_frame ? frameTexts(trip.day_frame) : null;
  const stopKey = (s: any, i: number) => s.location_id ?? `${i}-${s.poi_name}`;
  const mapsUrl = googleMapsRouteUrl(stopsWithCoords.map((s: any) => ({ lat: s.latitude, lng: s.longitude })));
  const first = stopsWithCoords[0];

  return (
    <>
      <div style={{ background: "#f8fafc", minHeight: "100vh", width: "100%", direction: "rtl" }}>

        {/* Header */}
        <div style={{ background: "linear-gradient(160deg, #0d9e6e 0%, #0bba7e 100%)", width: "100%" }}>
          <div className="wide-on-desktop" style={{ maxWidth: 600, margin: "0 auto", padding: "48px 20px 40px", display: "flex", gap: 16, alignItems: "flex-start" }}>
            <button onClick={() => navigate(backTo)}
              style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(255,255,255,0.2)", border: "none", borderRadius: 12, padding: "8px 12px", cursor: "pointer", color: "#fff", fontSize: 13, fontFamily: "Heebo, sans-serif" }}>
              <ArrowRight size={15} aria-hidden /> חזרה
            </button>
            <div style={{ textAlign: "right", flex: 1, minWidth: 0 }}>
              <h1 style={{ color: "#fff", fontSize: 22, fontWeight: 800, marginBottom: 4 }}>{trip.name}</h1>
              {trip.region && <p style={{ color: "rgba(255,255,255,0.8)", fontSize: 13 }}>{trip.region}</p>}
              {isOwner && !editing && (
                <button type="button" onClick={() => setEditing(true)}
                  style={{ marginTop: 8, display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.2)", border: "none", borderRadius: 10, padding: "6px 10px", cursor: "pointer", color: "#fff", fontSize: 12, fontWeight: 700, fontFamily: "Heebo, sans-serif" }}>
                  <Pencil size={13} aria-hidden /> עריכת שם ותיאור
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="wide-on-desktop desk-split" style={{ maxWidth: 600, margin: "0 auto", padding: "20px 16px", paddingBottom: 100 }}>

          {editing && (
            <TripEditForm trip={trip} onCancel={() => setEditing(false)}
              onSaved={(t) => { setTrip((cur: any) => cur && ({ ...cur, name: t.name, description: t.description })); refreshSavedTrip({ ...trip, name: t.name, description: t.description }); setEditing(false); }} />
          )}

          {fromOffline && (
            <div role="status" style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 14, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "#92400e", textAlign: "right", lineHeight: 1.5 }}>
              אין חיבור – מוצג העותק ששמרתם במכשיר ({new Date(fromOffline).toLocaleDateString("he-IL")}).
            </div>
          )}

          {/* Stats row */}
          <div style={{ background: "#fff", borderRadius: 16, padding: "16px 20px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)", display: "flex", justifyContent: "space-around", direction: "rtl" }}>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#1a2e2a" }}>{trip.total_duration_hours}</div>
              <div style={{ fontSize: 12, color: "#64748b" }}>שעות</div>
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#1a2e2a" }}>{trip.stops?.length || 0}</div>
              <div style={{ fontSize: 12, color: "#64748b" }}>עצירות</div>
            </div>
            {trip.difficulty && (
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: "#1a2e2a" }}>{trip.difficulty}</div>
                <div style={{ fontSize: 12, color: "#64748b" }}>קושי</div>
              </div>
            )}
          </div>

          {(trip.description || trip.why) && (
            <div style={{ background: "#fff", borderRadius: 16, padding: "16px 20px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)", textAlign: "right" }}>
              {trip.description && <p style={{ fontSize: 14, color: "#334155", lineHeight: 1.7, margin: 0 }}>{trip.description}</p>}
              {trip.why && (
                <div style={{ marginTop: trip.description ? 10 : 0, background: "#f0fdf8", borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: "#065f46", marginBottom: 2 }}>למה המסלול בנוי ככה</div>
                  <div style={{ fontSize: 14, color: "#065f46", lineHeight: 1.7 }}>{trip.why}</div>
                </div>
              )}
            </div>
          )}

          {trip.conditions && <TripConditions conditions={trip.conditions} />}

          {/* Only for a day that is still ahead. */}
          {!fromOffline && trip.conditions?.date >= localDate() && (
            <TripDayAlerts tripId={tripId} date={trip.conditions.date} shareKey={linkKey} style={{ background: "#fff", borderRadius: 16, padding: "16px 20px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)", textAlign: "right" }} />
          )}

          {/* Map */}
          {stopsWithCoords.length > 0 && (
            <div ref={mapBox} className="desk-side desk-map" style={{ marginBottom: 16 }}>
              <RouteMap
                height={300}
                activeId={activeStop}
                focusSeq={focusSeq}
                onSelect={setActiveStop}
                renderPopup={(_s, i) => <StopPopup stop={stopsWithCoords[i]} index={i} />}
                stops={stopsWithCoords.map((s: any, i: number) => ({
                  id: stopKey(s, i),
                  name: s.poi_name,
                  lat: s.latitude,
                  lng: s.longitude,
                  image: s.main_image,
                  time: s.arrival_time || null,
                }))}
                start={departure?.lat !== undefined && departure.lng !== undefined ? { lat: departure.lat, lng: departure.lng } : null}
              />
            </div>
          )}

          {/* Plan together — needs the server, so not on the offline copy */}
          {!fromOffline && userId && (
            <TripCollabPanel tripId={trip.id} tripName={trip.name} currentUserId={userId}
              stopLocationIds={stopLocationIds}
              onRouteChanged={() => setReloadKey(k => k + 1)}
              onLeft={() => navigate("/MyTrips")} />
          )}

          {/* Stops */}
          <div style={{ background: "#fff", borderRadius: 16, padding: "16px 20px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: "#1a2e2a", marginBottom: 16, textAlign: "right" }}>עצירות במסלול</h2>
            {!(trip.stops || []).length && (
              <p style={{ margin: 0, fontSize: 14, color: "#64748b", textAlign: "right" }}>אין עדיין עצירות במסלול הזה.</p>
            )}
            {frame && departure && <DayEdge flat icon={Navigation} time={departure.time} text={frame.departure} />}
            {(trip.stops || []).map((stop: any, index: number) => (
              <div key={stop.location_id ?? stop.poi_name ?? index} role="button" tabIndex={0}
                onClick={() => { if (stopsWithCoords.includes(stop)) focusStop(stopKey(stop, stopsWithCoords.indexOf(stop))); }}
                onKeyDown={e => { if (e.key === "Enter" && stopsWithCoords.includes(stop)) focusStop(stopKey(stop, stopsWithCoords.indexOf(stop))); }}
                title={stopsWithCoords.includes(stop) ? "הצגה על המפה" : undefined}
                style={{ display: "flex", gap: 12, marginBottom: 16, direction: "rtl", cursor: "pointer", borderRadius: 14, outline: activeStop !== null && activeStop === stopKey(stop, stopsWithCoords.indexOf(stop)) ? "2px solid #0d9e6e" : "none", outlineOffset: 4 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
                  <div style={{ width: 32, height: 32, borderRadius: "50%", background: "linear-gradient(135deg, #0d9e6e, #34d399)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 800, fontSize: 13 }}>{index + 1}</div>
                  {index < (trip.stops || []).length - 1 && <div style={{ flex: 1, width: 2, background: "#e2e8f0", minHeight: 24 }} />}
                </div>
                <div style={{ flex: 1, paddingBottom: index < (trip.stops || []).length - 1 ? 16 : 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                    <bdi dir="ltr" style={{ fontSize: 11, fontWeight: 800, color: "#0d9e6e", background: "#f0fdf8", padding: "2px 6px", borderRadius: 6, fontVariantNumeric: "tabular-nums" }}>
                      {stop.arrival_time ? `${stop.arrival_time}–${fromMinutes(toMinutes(stop.arrival_time) + (stop.duration_minutes || 60))}` : ""}
                    </bdi>
                    <span style={{ fontSize: 11, color: "#64748b" }}>{stayText(stop.duration_minutes)}</span>
                  </div>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    {stop.main_image && (
                      <img src={stop.main_image} alt="" loading="lazy" decoding="async" style={{ width: 44, height: 44, borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />
                    )}
                    <div style={{ flex: 1, minWidth: 0, textAlign: "right" }}>
                      <div style={{ fontWeight: 800, fontSize: 15, color: "#1a2e2a" }}>
                        {stop.poi_name}
                        {stop.is_pinned && (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, marginInlineStart: 8, background: "#f0fdf8", color: "#047857", borderRadius: 999, padding: "2px 8px", fontSize: 11.5, verticalAlign: "middle" }}>
                            <Pin size={12} aria-hidden="true" /> נעוצה
                          </span>
                        )}
                      </div>
                      {stop.category && <div style={{ fontSize: 12, color: "#64748b" }}>{stop.category}</div>}
                    </div>
                  </div>
                  {(stop.location_id || stopsWithCoords.includes(stop)) && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                      {stopsWithCoords.includes(stop) && (
                        <a href={wazeUrl(stop.latitude, stop.longitude)} target="_blank" rel="noopener noreferrer" aria-label={`ניווט ל${stop.poi_name}`}
                          onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 32, padding: "4px 12px", borderRadius: 10, border: "1.5px solid #0d9e6e", background: "#0d9e6e", color: "#fff", fontSize: 12.5, fontWeight: 800, textDecoration: "none", boxSizing: "border-box" }}>
                          <Navigation size={13} aria-hidden="true" /> ניווט
                        </a>
                      )}
                      {stop.location_id && <button type="button"
                        onClick={e => { e.stopPropagation(); navigate(`/POIDetail?id=${stop.location_id}`); }}
                        onKeyDown={e => e.stopPropagation()}
                        style={{ minHeight: 32, padding: "4px 12px", borderRadius: 10, border: "1.5px solid #0d9e6e", background: "#fff", color: "#0d9e6e", fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "Heebo, sans-serif" }}>
                        פרטים על המקום
                      </button>}
                      {stopsWithCoords.includes(stop) && (
                        <span style={{ fontSize: 12, color: "#64748b", alignSelf: "center" }}>לחצו על הכרטיס להצגה במפה</span>
                      )}
                    </div>
                  )}
                  {stop.reason && (
                    <div style={{ background: "#f0fdf8", borderRadius: 10, padding: "7px 12px", marginTop: 6, fontSize: 12.5, color: "#065f46", lineHeight: 1.5, textAlign: "right" }}><Glyph e="🧭" /> {stop.reason}</div>
                  )}
                  {stop.smart_insight && (
                    <div style={{ background: "#fffbeb", borderRadius: 10, padding: "8px 12px", display: "flex", alignItems: "flex-start", gap: 6, marginTop: 6 }}>
                      <span style={{ fontSize: 12, color: "#d97706", fontWeight: 600, flex: 1, textAlign: "right", lineHeight: 1.4 }}>{stop.smart_insight}</span>
                      <span style={{ fontSize: 14 }}><Glyph e="💡" /></span>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {frame && arrival && (
              <DayEdge flat icon={frame.returns ? House : Flag} time={arrival.time} text={frame.arrival}
                drive={arrival.drive_minutes ? `${arrival.drive_minutes} דק׳ נסיעה${arrival.distance_km ? ` (${arrival.distance_km} ק״מ)` : ""}` : undefined} />
            )}
          </div>

          {/* Live trip mode — the day itself: next stop, on-time status, sunset */}
          {(trip.stops || []).length > 0 && (
            <button onClick={() => navigate(`/TripLive?id=${trip.id}`)}
              style={{ width: "100%", marginBottom: 12, padding: "16px", border: "none", borderRadius: 16, background: "#1a2e2a", color: "#fff", fontSize: 16, fontWeight: 800, cursor: "pointer", fontFamily: "Heebo, sans-serif" }}>
              התחלנו! מצב טיול
            </button>
          )}

          {/* Action Buttons */}
          <div style={{ display: "flex", gap: 12 }}>
            <button onClick={handleShare} disabled={sharing}
              style={{ width: 56, height: 56, border: shared ? "2px solid #0d9e6e" : "2px solid #e2e8f0", borderRadius: 16, background: shared ? "#f0fdf8" : "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "all 0.2s ease" }}
              title="שיתוף המסלול">
              {getShareIcon(sharing, shared)}
            </button>
            <button
              onClick={() => {
                const url = mapsUrl
                  ?? (first ? `https://waze.com/ul?ll=${first.latitude},${first.longitude}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(trip.stops?.[0]?.poi_name || trip.region || "")}`);
                window.open(url, "_blank", "noopener,noreferrer");
              }}
              style={{ flex: 1, padding: "16px", border: "none", borderRadius: 16, background: "linear-gradient(135deg, #0d9e6e, #0bba7e)", color: "#fff", fontSize: 16, fontWeight: 800, cursor: "pointer", fontFamily: "Heebo, sans-serif", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, boxShadow: "0 4px 12px rgba(13, 158, 110, 0.2)" }}>
              {stopsWithCoords.length > 1 ? "נווט בכל המסלול" : "התחל ניווט"}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>
            </button>
          </div>

          <button onClick={handleOfflineToggle} disabled={saveProgress !== null}
            aria-pressed={savedOffline}
            style={{ width: "100%", marginTop: 12, padding: "12px", borderRadius: 14, border: savedOffline ? "2px solid #0d9e6e" : "2px solid #e2e8f0", background: savedOffline ? "#f0fdf8" : "#fff", color: savedOffline ? "#0d9e6e" : "#334155", fontSize: 14, fontWeight: 800, cursor: saveProgress !== null ? "wait" : "pointer", fontFamily: "Heebo, sans-serif" }}>
            {saveProgress !== null
              ? `שומר מפה לשימוש בלי קליטה… ${saveProgress}%`
              : savedOffline ? "✓ שמור במכשיר לשימוש בלי קליטה (הקישו להסרה)" : "שמור לשימוש בלי קליטה"}
          </button>

          <DayActions trip={trip} packing={tripPacking(trip)} showNavigation={false}
            link={trip.is_public ? tripShareUrl(tripId) : linkKey ? tripShareUrl(tripId, linkKey) : trip.link_shared && trip.share_key ? tripShareUrl(tripId, trip.share_key) : null} />

          {first && (
            <a href={`https://waze.com/ul?ll=${first.latitude},${first.longitude}&navigate=yes`} target="_blank" rel="noopener noreferrer"
              style={{ display: "block", marginTop: 10, textAlign: "center", fontSize: 13, color: "#0d9e6e", fontWeight: 700, textDecoration: "none" }}>
              או ב-Waze לעצירה הראשונה ({first.poi_name})
            </a>
          )}

          {shared && (
            <div style={{ marginTop: 10, textAlign: "center", fontSize: 13, color: "#0d9e6e", fontWeight: 700 }}>
              המסלול שותף
            </div>
          )}

          {/* The owner can take the link back: links sent so far stop opening. */}
          {userId != null && userId === trip.user_id && trip.link_shared && (
            <button onClick={handleStopSharing} disabled={stopping}
              style={{ display: "block", margin: "12px auto 0", background: "none", border: "none", color: "#64748b", fontSize: 13, fontWeight: 700, textDecoration: "underline", cursor: stopping ? "wait" : "pointer", fontFamily: "Heebo, sans-serif" }}>
              {stopping ? "מפסיק לשתף…" : "הפסקת שיתוף הקישור"}
            </button>
          )}
        </div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </>
  );
}
/** Owner-only form to rename a saved route and change its description. */
function TripEditForm({ trip, onCancel, onSaved }: { trip: any; onCancel: () => void; onSaved: (t: { name: string; description: string | null }) => void }) {
  const [name, setName] = useState<string>(trip.name ?? "");
  const [description, setDescription] = useState<string>(trip.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { nameRef.current?.focus(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = routeNameError(name);
    if (problem) { setError(problem); nameRef.current?.focus(); return; }
    setSaving(true);
    setError(null);
    try {
      const fields = { name: name.trim(), description: description.trim() || null };
      await api.trips.update(String(trip.id), fields as any);
      toast.success("המסלול עודכן");
      onSaved(fields);
    } catch (err: any) {
      setError(err?.message || "השמירה נכשלה, נסו שוב");
    } finally {
      setSaving(false);
    }
  };

  const field = { width: "100%", boxSizing: "border-box" as const, border: "1.5px solid #e2e8f0", borderRadius: 12, padding: "10px 12px", fontSize: 14, fontFamily: "Heebo, sans-serif", direction: "rtl" as const };
  return (
    <form onSubmit={submit} noValidate aria-label="עריכת המסלול"
      style={{ background: "#fff", borderRadius: 16, padding: "16px 20px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)", textAlign: "right" }}>
      <label htmlFor="trip-edit-name" style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#1a2e2a", marginBottom: 6 }}>שם המסלול *</label>
      <input id="trip-edit-name" ref={nameRef} value={name} maxLength={ROUTE_NAME_MAX}
        onChange={e => { setName(e.target.value); if (error) setError(null); }}
        aria-invalid={!!error} aria-describedby={error ? "trip-edit-error" : undefined}
        style={{ ...field, borderColor: error ? "#dc2626" : "#e2e8f0" }} />
      <label htmlFor="trip-edit-desc" style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#1a2e2a", margin: "12px 0 6px" }}>תיאור</label>
      <textarea id="trip-edit-desc" value={description} maxLength={1000} rows={3}
        onChange={e => setDescription(e.target.value)} style={{ ...field, resize: "vertical" }} />
      {error && <div id="trip-edit-error" role="alert" style={{ color: "#dc2626", fontSize: 13, marginTop: 8 }}>{error}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="submit" disabled={saving}
          style={{ flex: 1, background: "#0d9e6e", color: "#fff", border: "none", borderRadius: 12, padding: "10px 16px", cursor: saving ? "wait" : "pointer", fontWeight: 700, fontFamily: "Heebo, sans-serif" }}>
          {saving ? "שומר..." : "שמירה"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving}
          style={{ background: "#f1f5f9", color: "#334155", border: "none", borderRadius: 12, padding: "10px 16px", cursor: "pointer", fontWeight: 700, fontFamily: "Heebo, sans-serif" }}>
          ביטול
        </button>
      </div>
    </form>
  );
}
