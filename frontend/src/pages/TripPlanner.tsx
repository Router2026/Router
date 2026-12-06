import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api, streamGenerateRoute, toast, type AiGroupType } from '../api';
import { useAuth } from '../context/AuthContext';
import RouteGeneratingOverlay, { type GeneratingPhase } from '../components/RouteGeneratingOverlay';
import { useAgentRun } from '../hooks/useAgentRun';
import { FORM_AGENTS } from '../utils/agents';
import { defaultTripSchedule, describeRouteError, isAbortError, saveDraft, takeDraft, type RouteErrorInfo } from '../utils/aiRoutePlanner';
import {
  Baby, Droplets, FerrisWheel, Footprints, Gem, Heart, House, KeyRound, Landmark, MapPin,
  Mountain, PenLine, Search, Sparkles, TriangleAlert, User, Users, Waves, Wine, type LucideIcon,
} from 'lucide-react';
import IconText from '../components/IconText';
import DateField from '../components/DateField';
import TimeField from '../components/TimeField';
import { REGION_ICONS } from '../utils/regionIcons';

/** Today in Israel, "YYYY-MM-DD": the earliest trip date the form accepts. */
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

// These stay local — UI-only choices not stored in backend
const GROUP_TYPES = [
  { id: 'solo',    name: 'יחיד',           icon: User },
  { id: 'couple',  name: 'זוג',             icon: Heart },
  { id: 'family',  name: 'משפחה',           icon: Baby },
  { id: 'friends', name: 'חברים',           icon: Users },
];

const STYLES: { id: string; name: string; icon: LucideIcon }[] = [
  { id: 'history', name: 'היסטוריה ותרבות', icon: Landmark },
  { id: 'water',   name: 'מים ומעיינות',    icon: Droplets },
  // One chip for both: "צילום ונוף" and "נופים ומצפים" looked the same to users. It sends both
  // styles (photo → lookouts/geology, nature → reserves/forests/springs), see requestStyles.
  { id: 'nature',  name: 'נוף, מצפים וצילום', icon: Mountain },
  { id: 'hiking',  name: 'טיולים ומסלולים', icon: Footprints },
  { id: 'beach',   name: 'חופים וים',       icon: Waves },
  { id: 'geology', name: 'גיאולוגיה',       icon: Gem },
  { id: 'wine',    name: 'יין ואוכל',       icon: Wine },
  { id: 'village', name: 'כפרים ומסורת',    icon: House },
  { id: 'family_activities', name: 'פעילויות לילדים', icon: FerrisWheel },
];

/** Styles as the server knows them: the merged landscape chip stands for nature + photo. */
const requestStyles = (chosen: string[]) => [...new Set(chosen.flatMap(s => (s === 'nature' || s === 'photo' ? ['nature', 'photo'] : [s])))];

const STOP_COUNTS = ['3', '5', '7'];
const STEPS = ['אזור', 'הרכב', 'סגנון', 'פרטים'];


export default function TripPlanner() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoggedIn, isLoading: authLoading } = useAuth();
  const needsLogin = !authLoading && !isLoggedIn;
  const [step, setStep] = useState(0);
  const [region, setRegion] = useState('');
  const [groupType, setGroupType] = useState('');
  const [styles, setStyles] = useState<string[]>([]);
  // Opens on a time that hasn't passed: later today, or tomorrow when it's too late (e.g. 20:09).
  const [initialSchedule] = useState(() => defaultTripSchedule());
  const [startTime, setStartTime] = useState(initialSchedule.startTime);
  const [endTime, setEndTime] = useState(initialSchedule.endTime);
  const [stops, setStops] = useState('5');
  const [date, setDate] = useState(initialSchedule.date);
  const [phase, setPhase] = useState<GeneratingPhase | null>(null);
  const [genError, setGenError] = useState<RouteErrorInfo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const agents = useAgentRun(FORM_AGENTS);

  // Restore the wizard after returning from the login page.
  useEffect(() => {
    const draft = takeDraft();
    if (!draft) return;
    setStep(draft.step);
    setRegion(draft.region);
    setGroupType(draft.groupType);
    setStyles([...new Set(draft.styles.map(s => (s === 'photo' ? 'nature' : s)))]);
    setStartTime(draft.startTime);
    setEndTime(draft.endTime);
    setStops(draft.stops);
    if (draft.date) setDate(draft.date);
  }, []);

  // Cancel an in-flight request if the user leaves the page.
  useEffect(() => () => abortRef.current?.abort(), []);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [apiRegions, setApiRegions] = useState<Array<{ id: string; name: string; icon: LucideIcon }>>([]);

  useEffect(() => {
    if (navigator.geolocation) {
      setLocationLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setLocationLoading(false);
        },
        () => setLocationLoading(false),
        { timeout: 8000 }
      );
    }
  }, []);

  useEffect(() => {
    api.regions.list().then(regions => {
      setApiRegions(regions.map(r => ({ id: r.slug || String(r.id), name: r.name, icon: REGION_ICONS[r.name] || MapPin })));
    }).catch(() => {
      // Fallback if regions fail to load
      setApiRegions([
        { id: 'golan', name: 'גולן' }, { id: 'galil_u', name: 'גליל עליון' },
        { id: 'galil_t', name: 'גליל תחתון' }, { id: 'carmel', name: 'כרמל' },
        { id: 'mercaz', name: 'מרכז' }, { id: 'jeru', name: 'ירושלים' },
        { id: 'darom', name: 'דרום' }, { id: 'eilat', name: 'אילת' },
      ].map(r => ({ ...r, icon: REGION_ICONS[r.name] || MapPin })));
    });
  }, []);

  const REGIONS = apiRegions;

  const toggleStyle = (id: string) => {
    setStyles(prev => prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]);
  };

  const goToLogin = () => {
    // Keep the user's choices so they land back on the last step after login.
    saveDraft({ step, region, groupType, styles, startTime, endTime, stops, date });
    navigate('/Login', { state: { from: location } });
  };

  const undoSave = async (tripId: string) => {
    try {
      await api.trips.delete(tripId);
      toast.success('המסלול לא נשמר');
      navigate('/TripPlanner', { replace: true });
    } catch {
      toast.error('לא הצלחנו לבטל את השמירה. אפשר למחוק את המסלול מ"הטיולים שלי"');
    }
  };

  const cancelGenerate = () => {
    abortRef.current?.abort();
  };

  const handleGenerate = async () => {
    if (needsLogin) {
      goToLogin();
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('planning');
    setGenError(null);
    agents.reset();
    try {
      const selectedRegionName = REGIONS.find(r => r.id === region)?.name || region;
      // Streams each agent's progress into the overlay, then resolves with the route.
      const route = await streamGenerateRoute({
        region: selectedRegionName,
        groupType: groupType as AiGroupType,
        styles: requestStyles(styles),
        startTime,
        endTime,
        maxStops: Number.parseInt(stops, 10) || undefined,
        userLocation,
        date: date || null,
      }, agents.onStep, controller.signal);

      if (controller.signal.aborted) return;
      setPhase('saving');
      // Stops carry location_id, so the saved route links to real DB locations.
      const saved = await api.trips.create({
        name: route.name,
        description: route.description,
        why: route.why ?? null,
        conditions: route.conditions ?? null,
        region: route.region,
        region_id: route.region_id,
        group_type: GROUP_TYPES.find(g => g.id === route.group_type)?.name ?? route.group_type,
        style: route.style,
        total_duration_hours: route.total_duration_hours,
        total_distance_km: route.total_distance_km,
        stops: route.stops.map(s => ({
          location_id: s.location_id,
          poi_name: s.poi_name,
          arrival_time: s.arrival_time,
          duration_minutes: s.duration_minutes,
          smart_insight: s.smart_insight,
          reason: s.reason ?? null,
          order_index: s.order_index,
        })),
      });

      if (route.notice) toast.info(route.notice);
      if (route.source === 'fallback') {
        toast.info('ה-AI לא היה זמין כרגע, אז בנינו מסלול מהמקומות הקרובים והמומלצים באזור');
      }
      // Saved right away (the trip page needs a stored route); say so, and let the user take it back.
      toast.success('המסלול נשמר ב"הטיולים שלי"', {
        duration: 10_000,
        action: { label: 'בטל שמירה', onClick: () => { void undoSave(saved.id); } },
      });
      navigate(`/TripDetail?id=${saved.id}`);
    } catch (e) {
      if (isAbortError(e)) return;
      console.error('Trip generation failed:', e);
      setGenError(describeRouteError(e));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      agents.stop();
      setPhase(null);
    }
  };

  const canNext = [
    !!region,
    !!groupType,
    styles.length > 0,
    true,
  ][step];

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', display: 'flex', flexDirection: 'column', width: '100%' }}>

      {/* ── Header (Full Width) ── */}
      <div style={{
        background: 'linear-gradient(160deg, #0d9e6e 0%, #0bba7e 100%)',
        width: '100%',
      }}>
        {/* Header Content (Centered) */}
        <div style={{
          maxWidth: 600, margin: '0 auto', position: 'relative',
          paddingTop: 48, paddingBottom: 64, paddingLeft: 20, paddingRight: 20, textAlign: 'center'
        }}>
          {/* Back button */}
          <button onClick={() => navigate(-1)} style={{
            position: 'absolute', top: 16, right: 16,
            background: 'rgba(255,255,255,0.2)', border: 'none',
            borderRadius: 12, padding: '8px 12px', cursor: 'pointer', color: '#fff',
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: 'rgba(255,255,255,0.2)', borderRadius: 16,
            padding: '5px 14px', marginBottom: 12, fontSize: 12, fontWeight: 600, color: '#fff',
          }}>
            <Sparkles size={13} aria-hidden="true" /> מתכנן מסלול חכם
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: '#fff', marginBottom: 6 }}>בוא ניצור לך מסלול</h1>
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.85)', fontWeight: 500 }}>
            ענה על כמה שאלות ונבנה לך יום מושלם
          </p>
        </div>
      </div>

      {/* ── Main Content Container (Centered) ── */}
      <div style={{ maxWidth: 600, margin: '0 auto', width: '100%', padding: '0 16px', position: 'relative', zIndex: 10, marginTop: -32, paddingBottom: 60 }}>

        {needsLogin && (
          <div role="note" style={{
            background: '#fff', border: '1px solid #a7f3d0', borderRadius: 14, padding: '12px 14px', marginBottom: 12,
            display: 'flex', alignItems: 'center', gap: 12, direction: 'rtl', boxShadow: '0 4px 16px rgba(0,0,0,0.05)',
          }}>
            <KeyRound size={18} color="#0d9e6e" aria-hidden="true" style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
              <strong>יצירת מסלול דורשת התחברות.</strong> אפשר למלא עכשיו, והבחירות יחכו לך אחרי ההתחברות.
            </div>
            <button type="button" onClick={goToLogin} style={{
              background: '#0d9e6e', color: '#fff', border: 'none', borderRadius: 10, padding: '8px 14px',
              fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', flexShrink: 0,
            }}>התחברות</button>
          </div>
        )}

        {/* Stepper */}
        <div style={{
          background: '#fff', borderRadius: 16,
          boxShadow: '0 8px 32px rgba(0,0,0,0.08)', padding: '20px 16px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          marginBottom: 24,
        }}>
          {STEPS.map((label, i) => {
            const done = i < step;
            const active = i === step;
            const stepBg = done || active ? '#0d9e6e' : '#f1f5f9';
            const stepBorder = done || active ? '2px solid #0d9e6e' : '2px solid #e2e8f0';
            return (
              <React.Fragment key={label}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: '50%',
                    background: stepBg,
                    color: done || active ? '#fff' : '#94a3b8',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13, fontWeight: 800, border: stepBorder,
                  }}>
                    {done ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                    ) : (i + 1)}
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: active ? '#0d9e6e' : '#94a3b8' }}>{label}</span>
                </div>
                {i < STEPS.length - 1 && (
                  <div style={{ flex: 1, height: 3, background: i < step ? '#0d9e6e' : '#e2e8f0', marginBottom: 16, borderRadius: 3, margin: '0 4px' }} />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Free-text alternative: the same agents, from a sentence */}
        {step === 0 && (
          <button
            type="button"
            onClick={() => navigate('/AgentPlanner')}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, padding: '12px 16px',
              background: '#f0fdf8', border: '1.5px dashed #6ee7b7', borderRadius: 14, cursor: 'pointer',
              fontFamily: 'Heebo, sans-serif', direction: 'rtl', textAlign: 'right',
            }}
          >
            <PenLine size={22} color="#0d9e6e" aria-hidden="true" style={{ flexShrink: 0 }} />
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 800, color: '#065f46' }}>מעדיפים לכתוב במילים שלכם?</span>
              <span style={{ display: 'block', fontSize: 12, color: '#047857' }}>למשל "טיול קל עם ילדים בגליל עם מים, מחר מ-9" — והסוכנים יבנו את היום</span>
            </span>
            <span aria-hidden="true" style={{ color: '#0d9e6e', fontWeight: 800 }}>←</span>
          </button>
        )}

        {/* Step Content */}
        <div style={{
          background: '#fff', borderRadius: 16,
          boxShadow: '0 4px 20px rgba(0,0,0,0.05)',
          padding: '32px 20px',
          marginBottom: 24,
        }}>
          {/* STEP 0: Region */}
          {step === 0 && (
            <>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>לאן נוסעים?</h2>
              <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>בחרו את האזור לטיול</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }}>
                {REGIONS.map(r => (
                  <button key={r.id} onClick={() => setRegion(r.id)} style={{
                    border: `2px solid ${region === r.id ? '#0d9e6e' : '#f1f5f9'}`,
                    borderRadius: 16, padding: '20px 12px', background: region === r.id ? '#f0fdf8' : '#fff',
                    cursor: 'pointer', display: 'flex', flexDirection: 'column',
                    alignItems: 'center', gap: 12, transition: 'all 0.2s ease',
                    boxShadow: region === r.id ? '0 4px 12px rgba(13, 158, 110, 0.15)' : 'none'
                  }}>
                    <IconText icon={r.icon} size={30} color={region === r.id ? '#0d9e6e' : '#64748b'} />
                    <span style={{ fontSize: 15, fontWeight: 800, color: region === r.id ? '#0d9e6e' : '#334155' }}>{r.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* STEP 1: Group type */}
          {step === 1 && (
            <>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>עם מי הטיול?</h2>
              <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>זה יעזור לנו להתאים את המסלול</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }}>
                {GROUP_TYPES.map(g => (
                  <button key={g.id} onClick={() => setGroupType(g.id)} style={{
                    border: `2px solid ${groupType === g.id ? '#0d9e6e' : '#f1f5f9'}`,
                    borderRadius: 16, padding: '28px 12px', background: groupType === g.id ? '#f0fdf8' : '#fff',
                    cursor: 'pointer', display: 'flex', flexDirection: 'column',
                    alignItems: 'center', gap: 12, transition: 'all 0.2s ease',
                    boxShadow: groupType === g.id ? '0 4px 12px rgba(13, 158, 110, 0.15)' : 'none'
                  }}>
                    <IconText icon={g.icon} size={34} color={groupType === g.id ? '#0d9e6e' : '#64748b'} />
                    <span style={{ fontSize: 16, fontWeight: 800, color: groupType === g.id ? '#0d9e6e' : '#334155' }}>{g.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* STEP 2: Styles */}
          {step === 2 && (
            <>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>מה מעניין אותך?</h2>
              <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>אפשר לבחור כמה אפשרויות</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }}>
                {STYLES.map(st => {
                  const active = styles.includes(st.id);
                  return (
                    <button key={st.id} onClick={() => toggleStyle(st.id)} style={{
                      border: `2px solid ${active ? '#0d9e6e' : '#f1f5f9'}`,
                      borderRadius: 16, padding: '24px 12px', background: active ? '#f0fdf8' : '#fff',
                      cursor: 'pointer', display: 'flex', flexDirection: 'column',
                      alignItems: 'center', gap: 12, transition: 'all 0.2s ease',
                      boxShadow: active ? '0 4px 12px rgba(13, 158, 110, 0.15)' : 'none'
                    }}>
                      <IconText icon={st.icon} size={30} color={active ? '#0d9e6e' : '#64748b'} />
                      <span style={{ fontSize: 14, fontWeight: 800, color: active ? '#0d9e6e' : '#334155', textAlign: 'center' }}>{st.name}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* STEP 3: Details */}
          {step === 3 && (
            <div style={{ maxWidth: 400, margin: '0 auto' }}>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>פרטים אחרונים</h2>
              <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>כמעט סיימנו!</p>

              <label htmlFor="tp-date" style={{ fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 8, textAlign: 'right' }}>
                תאריך הטיול (אופציונלי)
              </label>
              <DateField id="tp-date" value={date} min={todayIso()} onChange={setDate} placeholder="היום"
                ariaDescribedBy="tp-date-hint" style={{
                width: '100%', padding: '14px 16px', border: '2px solid #e2e8f0', boxSizing: 'border-box',
                borderRadius: 14, fontSize: 15, marginBottom: 6, fontFamily: 'Heebo, sans-serif',
                background: '#f8fafc', color: '#334155'
              }} />
              <div id="tp-date-hint" style={{ fontSize: 12, color: '#64748b', marginBottom: 24, textAlign: 'right' }}>
                לפי התאריך נבדוק את התחזית ונתאים את המסלול למזג האוויר. בלי תאריך נתכנן להיום, מהשעה שבחרת או מעכשיו אם היא כבר עברה.
              </div>

              <div style={{ fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 10, textAlign: 'right' }}>
                שעות הטיול
              </div>
              <div style={{ display: 'flex', gap: 12, marginBottom: 24, alignItems: 'center' }}>
                {/* RTL row: start on the right, end on the left */}
                {([['התחלה', 'tp-start', startTime, setStartTime], ['סיום', 'tp-end', endTime, setEndTime]] as const).map(([label, idPrefix, value, set], i) => (
                  <React.Fragment key={idPrefix}>
                    {i === 1 && <div aria-hidden="true" style={{ color: '#94a3b8', fontWeight: 800, paddingTop: 20 }}>—</div>}
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600, textAlign: 'center', marginBottom: 4 }}>{label}</div>
                      <TimeField label={`שעת ${label}`} idPrefix={idPrefix} value={value} onChange={set} style={{
                        padding: '10px 12px', border: '2px solid #e2e8f0', borderRadius: 12,
                        background: '#f8fafc', color: '#334155',
                      }} />
                    </div>
                  </React.Fragment>
                ))}
              </div>

              {/* Location status */}
              {(() => {
                let locationStatusText: string;
                if (locationLoading) {
                  locationStatusText = 'מאתר מיקום...';
                } else if (userLocation) {
                  locationStatusText = 'מיקום זוהה — יחושב זמן נסיעה';
                } else {
                  locationStatusText = 'לא זוהה מיקום';
                }
                return (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end',
                    marginBottom: 24, padding: '10px 14px', borderRadius: 12,
                    background: userLocation ? '#f0fdf8' : '#f8fafc',
                    border: `1.5px solid ${userLocation ? '#6ee7b7' : '#e2e8f0'}`,
                  }}>
                    <span style={{ fontSize: 13, color: userLocation ? '#0d9e6e' : '#94a3b8', fontWeight: 700 }}>
                      {locationStatusText}
                    </span>
                    <IconText icon={userLocation ? MapPin : Search} size={17} color={userLocation ? '#0d9e6e' : '#94a3b8'} />
                  </div>
                );
              })()}

              <div style={{ fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 10, textAlign: 'right' }}>
                מספר עצירות מקסימלי
              </div>
              <div style={{ display: 'flex', gap: 10, marginBottom: 32, justifyContent: 'flex-end', flexDirection: 'row-reverse' }}>
                {STOP_COUNTS.map(c => (
                  <button key={c} onClick={() => setStops(c)} style={{
                    flex: 1, padding: '12px 8px',
                    border: `2px solid ${stops === c ? '#0d9e6e' : '#e2e8f0'}`,
                    borderRadius: 12, background: stops === c ? '#f0fdf8' : '#fff',
                    color: stops === c ? '#0d9e6e' : '#64748b',
                    fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
                    transition: 'all 0.2s ease'
                  }}>
                    עצירות {c}
                  </button>
                ))}
              </div>

            </div>
          )}
        </div>

        {/* Bottom Buttons */}
        <div style={{ display: 'flex', gap: 16 }}>
          {step > 0 && (
            <button onClick={() => setStep(s => s - 1)} style={{
              flex: 1, padding: '18px', border: '2px solid #cbd5e1',
              borderRadius: 16, background: '#fff', fontSize: 16, fontWeight: 800,
              cursor: 'pointer', color: '#475569', fontFamily: 'Heebo, sans-serif',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              transition: 'all 0.2s ease'
            }}>
              חזרה
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          )}

          {step < 3 ? (
            <button
              onClick={() => setStep(s => s + 1)}
              disabled={!canNext}
              style={{
                flex: 2, padding: '18px', border: 'none',
                borderRadius: 16,
                background: canNext ? '#6ee7b7' : '#e2e8f0',
                color: canNext ? '#064e3b' : '#94a3b8',
                fontSize: 16, fontWeight: 800, cursor: canNext ? 'pointer' : 'not-allowed',
                fontFamily: 'Heebo, sans-serif',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                transition: 'all 0.2s ease'
              }}
            >
              המשך
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          ) : (
            <button
              onClick={needsLogin ? goToLogin : handleGenerate}
              disabled={phase !== null || authLoading}
              style={{
                flex: 2, padding: '18px', border: 'none',
                borderRadius: 16,
                background: needsLogin ? '#0d9e6e' : '#6ee7b7',
                color: needsLogin ? '#fff' : '#064e3b', fontSize: 16, fontWeight: 800,
                cursor: phase !== null ? 'wait' : 'pointer',
                fontFamily: 'Heebo, sans-serif',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                transition: 'all 0.2s ease'
              }}
            >
              <IconText icon={needsLogin ? KeyRound : Sparkles} size={18} gap={8}>{needsLogin ? 'התחברו כדי לתכנן מסלול' : 'צרו מסלול'}</IconText>
            </button>
          )}
        </div>

        {needsLogin && step === 3 && (
          <p style={{ margin: '12px 0 0', fontSize: 13, color: '#64748b', textAlign: 'center', direction: 'rtl' }}>
            הבחירות שלך יישמרו ותחזור לכאן אחרי ההתחברות
          </p>
        )}

        {genError && (
          <div role="alert" style={{ margin: '12px 0', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '12px 16px', color: '#dc2626', fontSize: 13, fontWeight: 600, textAlign: 'center', direction: 'rtl' }}>
            <IconText icon={TriangleAlert} size={15} gap={6}>{genError.message}</IconText>
            {(genError.canRetry || genError.kind === 'auth') && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  onClick={genError.kind === 'auth' ? goToLogin : handleGenerate}
                  style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 10, padding: '8px 18px', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}
                >
                  {genError.kind === 'auth' ? 'התחברות' : 'נסו שוב'}
                </button>
              </div>
            )}
          </div>
        )}

        {phase && (
          <RouteGeneratingOverlay
            phase={phase}
            keys={agents.visible}
            state={agents.state}
            startedAt={agents.startedAt}
            withSaving
            onCancel={cancelGenerate}
          />
        )}

      </div>
    </div>
  );
}