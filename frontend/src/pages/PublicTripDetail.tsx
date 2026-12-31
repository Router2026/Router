/* eslint-disable @typescript-eslint/no-explicit-any */
// src/pages/PublicTripDetail.tsx — a community route: the description, the day hour by hour, what to
// expect there now, how to get to the start, and what other travellers added. The owner edits it here.
import { profilePath } from '../utils/profileLinks';
import { splitStyles } from '../utils/tripStyles';
import { shareLink } from '../utils/share';
import { googleMapsRouteUrl } from '../utils/routeSchedule';
import RouterBadge from '../components/community/RouterBadge';
import StarRating from '../components/community/StarRating';
import TripCover from '../components/community/TripCover';
import RouteTimeline from '../components/community/RouteTimeline';
import PracticalFields from '../components/community/PracticalFields';
import { RouteReports, RouteWeather } from '../components/community/RouteConditions';
import { accessibleText, C, costText, DIFF_COLOR, groupLabel, hoursText, kmText, plainText, practicalOf, seasonsText } from '../components/community/routeFacts';
import { useState, useEffect, useRef } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { MapContainer, Polyline, Marker, useMap } from 'react-leaflet';
import { BaseTileLayer } from '../utils/mapTiles';
import { creatorName, nameOf } from '../utils/publicName';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api, toast, type PublicTrip, type PublicTripLocation, type RoutePractical, type RouteComment, type RouteImage, type CommunityMedia } from '../api';
import { useAuth } from '../context/AuthContext';
import {
  Accessibility, Bookmark, CalendarDays, Camera, Car, ChevronDown, ChevronRight, ChevronUp, Circle, CircleCheck, CircleParking, Clock, Droplets, Eye,
  Heart, Image as ImageIcon, Leaf, MapPin, MapPinOff, MessageCircle, Navigation, Pencil, Plus, RefreshCw, Share2, Sparkles, Ticket, Users, Video, type LucideIcon,
} from 'lucide-react';
import IconText from '../components/IconText';
import Spinner from '../components/Spinner';
import ConfirmDelete from '../components/ConfirmDelete';
import { escapeHtml } from '../utils/helper';
import { useSeo } from '../seo';
import LoadError from '../components/LoadError';
import { isMissing } from '../utils/loadError';
import {
  usePublicTrip, useSetRouteSaved, useInvalidateTrip,
  useTripLikes, useToggleTripLike,
  useTripRating, useSetTripRating,
  useTripComments, useAddTripComment, useDeleteTripComment,
  useTripImages,
  useTripCommunityMedia, useAddTripCommunityMedia, useDeleteTripCommunityMedia,
} from '../hooks/useTrips';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const CAT_COLOR: Record<string, string> = {
  טבע: '#16a34a', מעיין: '#0284c7', מצפה: '#d97706',
  נחל: '#0891b2', 'אתר היסטורי': '#7c3aed', גיאולוגיה: '#b45309', חוף: '#0ea5e9',
};
const card: React.CSSProperties = { background: '#fff', borderRadius: 16, padding: 20, marginBottom: 14, boxShadow: '0 2px 12px rgba(0,0,0,0.05)' };
const h2: React.CSSProperties = { margin: '0 0 12px', fontSize: 18, fontWeight: 800, color: C.ink };
const h3: React.CSSProperties = { margin: '14px 0 4px', fontSize: 15, fontWeight: 800, color: C.ink };
const prose: React.CSSProperties = { margin: '0 0 10px', fontSize: 15, lineHeight: 1.75, color: C.text, whiteSpace: 'pre-line', overflowWrap: 'anywhere', maxWidth: '68ch' };
const action: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 44, padding: '0 16px', borderRadius: 12, border: `1.5px solid ${C.line}`, background: '#fff', color: C.text, fontSize: 14, fontWeight: 700, fontFamily: 'Heebo, sans-serif', cursor: 'pointer', textDecoration: 'none', boxSizing: 'border-box' };

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length > 1) { map.fitBounds(L.latLngBounds(points).pad(0.2)); }
    else if (points.length === 1) { map.setView(points[0], 13); }
  }, [points, map]);
  return null;
}

function StopMarker({ loc, index }: { loc: any; index: number }) {
  const map = useMap();
  const icon = L.divIcon({
    html: loc.main_image
      ? `<div style="position:relative;width:48px;height:48px;border-radius:12px;overflow:hidden;border:3px solid #0d9e6e;box-shadow:0 3px 12px rgba(0,0,0,0.35);cursor:pointer;">
          <img src="${escapeHtml(loc.main_image)}" alt="" style="width:100%;height:100%;object-fit:cover;" onerror="this.onerror=null;var fb=document.createElement('div');fb.setAttribute('style','width:100%;height:100%;background:#0d9e6e;display:flex;align-items:center;justify-content:center;color:#fff;font-size:16px;font-weight:900');fb.textContent='${index + 1}';this.parentElement.replaceChild(fb,this)"/>
          <div style="position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,rgba(0,0,0,0.7));color:#fff;font-size:9px;font-weight:800;padding:4px;text-align:center;font-family:Heebo,Arial;">${index + 1}</div>
        </div>`
      : `<div style="width:36px;height:36px;border-radius:12px;background:${CAT_COLOR[loc.category] || '#0d9e6e'};border:3px solid #fff;display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:900;box-shadow:0 3px 10px rgba(0,0,0,0.3);font-family:Heebo,Arial;">${index + 1}</div>`,
    className: '',
    iconSize: loc.main_image ? [48, 48] : [36, 36],
    iconAnchor: loc.main_image ? [24, 24] : [18, 18],
  });
  return (
    <Marker position={[loc.latitude, loc.longitude]} icon={icon}
      eventHandlers={{ click: () => map.flyTo([loc.latitude, loc.longitude], Math.max(map.getZoom(), 13), { duration: 0.6 }) }} />
  );
}

function filterOutExistingStops(
  results: any[],
  editStops: Array<{ id: number }>,
): any[] {
  return results.filter(r => !editStops.some(s => s.id === Number.parseInt(r.id)));
}

export default function PublicTripDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const tripId = Number.parseInt(id ?? '', 10);
  const isGuest = !user || (user as any).isGuest === true;

  const [trip, setTrip] = useState<PublicTrip | null>(null);

  // Social
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [likeLoading, setLikeLoading] = useState(false);
  const [practical, setPractical] = useState<RoutePractical>({});
  const [comments, setComments] = useState<RouteComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentLoading, setCommentLoading] = useState(false);
  const [avgRating, setAvgRating] = useState(0);
  const [ratingsCount, setRatingsCount] = useState(0);
  const [userRating, setUserRating] = useState(0);
  const [ratingLoading, setRatingLoading] = useState(false);
  const [pendingRating, setPendingRating] = useState(0);

  // Owner edit
  const [editDesc, setEditDesc] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [savingMedia, setSavingMedia] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [dragOverImage, setDragOverImage] = useState(false);
  const [dragOverVideo, setDragOverVideo] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  const [routeImages, setRouteImages] = useState<RouteImage[]>([]);
  const [uploadingRouteImage, setUploadingRouteImage] = useState(false);
  const [selectedGalleryImg, setSelectedGalleryImg] = useState<string | null>(null);
  const [editPOI, setEditPOI] = useState('');
  const [editRecommendedStops, setEditRecommendedStops] = useState('');
  const routeImageInputRef = useRef<HTMLInputElement>(null);

  // Community media (any logged-in user)
  const [communityMedia, setCommunityMedia] = useState<CommunityMedia[]>([]);
  const [addingMedia, setAddingMedia] = useState(false);
  const [communityMediaTab, setCommunityMediaTab] = useState<'image' | 'video'>('image');
  const communityImageRef = useRef<HTMLInputElement>(null);
  const communityVideoRef = useRef<HTMLInputElement>(null);
  const [showAddMedia, setShowAddMedia] = useState(false);
  const [mediaCaption, setMediaCaption] = useState('');

  // Stops editor state
  const [editTab, setEditTab] = useState<'content' | 'stops'>('content');
  const [editStops, setEditStops] = useState<Array<{ id: number; name: string; category: string; main_image: string | null }>>([]);
  const [stopSearch, setStopSearch] = useState('');
  const [stopSearchResults, setStopSearchResults] = useState<any[]>([]);
  const [searchingStops, setSearchingStops] = useState(false);
  const [savingStops, setSavingStops] = useState(false);
  const stopSearchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Cached data fetching (replaces separate useEffect + setState) ─────
  const { data: tripData, isLoading: tripLoading, isError: tripError, error: tripErr, isFetching: tripFetching, refetch: refetchTrip } = usePublicTrip(tripId);

  // Sync derived display state when trip data loads
  useEffect(() => {
    if (!tripData) return;
    setTrip(tripData);
    setLikesCount(tripData.likes_count ?? 0);
    setAvgRating(tripData.average_rating ?? 0);
    setRatingsCount(tripData.ratings_count ?? 0);
    setEditDesc(tripData.user_description ?? '');
    setEditPOI((tripData as any).points_of_interest ?? '');
    setEditRecommendedStops((tripData as any).recommended_stops ?? '');
    setPractical(practicalOf(tripData));
    setEditStops(tripData.locations.map(l => ({
      id: l.location_id, name: l.name,
      category: l.category, main_image: l.main_image,
    })));
  }, [tripData]);

  const isAuth = !!user && !isGuest;
  const setSaved = useSetRouteSaved();
  const invalidate = useInvalidateTrip();
  /** After an edit: this page, the community list and My Trips ask the server again. */
  const refreshEverywhere = () => { invalidate(tripId); invalidate(); };

  // One view per visit of the browser tab; the server also counts each viewer once a day.
  const loadedId = tripData?.id;
  useEffect(() => {
    if (!loadedId) return;
    const key = `route_viewed_${loadedId}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* storage blocked: count it anyway */ }
    api.publicTrips.countView(loadedId).catch(() => { /* a counter only */ });
  }, [loadedId]);

  const { data: likesData }  = useTripLikes(tripId, isAuth);
  const { data: ratingData } = useTripRating(tripId, isAuth);
  const { data: commentsData } = useTripComments(tripId);
  const { data: routeImagesData } = useTripImages(tripId);
  const { data: communityMediaData } = useTripCommunityMedia(tripId);

  // Sync state from cache
  useEffect(() => { if (likesData)  { setLiked(likesData.liked); setLikesCount(likesData.likes_count); } }, [likesData]);
  useEffect(() => { if (ratingData) { setAvgRating(ratingData.average_rating); setRatingsCount(ratingData.ratings_count); setUserRating(ratingData.user_rating ?? 0); } }, [ratingData]);
  useEffect(() => { if (commentsData) setComments(commentsData); }, [commentsData]);
  useEffect(() => { if (routeImagesData) setRouteImages(routeImagesData); }, [routeImagesData]);
  useEffect(() => { if (communityMediaData) setCommunityMedia(communityMediaData); }, [communityMediaData]);

  // Mutations
  const toggleLikeMut   = useToggleTripLike(tripId);
  const setRatingMut    = useSetTripRating(tripId);
  const addCommentMut   = useAddTripComment(tripId);
  const delCommentMut   = useDeleteTripComment(tripId);
  const addMediaMut     = useAddTripCommunityMedia(tripId);
  const delMediaMut     = useDeleteTripCommunityMedia(tripId);

  const loading  = tripLoading;
  const notFound = tripError && isMissing(tripErr);

  const isOwner = !!user && Number(user.id) === trip?.user_id;

  const handleLike = async () => {
    if (!isAuth) { navigate('/Login'); return; }
    if (isOwner) return;
    setLikeLoading(true);
    try {
      const res = await toggleLikeMut.mutateAsync();
      setLiked(res.liked); setLikesCount(res.likes_count);
    } catch { toast.error('הלייק לא נשמר. נסו שוב.'); } finally { setLikeLoading(false); }
  };

  const handleSave = () => {
    if (!isAuth) { navigate('/Login'); return; }
    if (!trip || setSaved.isPending) return;
    const saved = !trip.user_saved;
    setSaved.mutate({ trip, saved }, {
      onSuccess: () => toast.success(saved ? 'המסלול נשמר במועדפים' : 'המסלול הוסר מהשמורים'),
      onError: err => toast.error(err instanceof Error ? err.message : 'השמירה לא הצליחה'),
    });
  };

  // A star click only picks; "שמור דירוג" saves it, "ביטול" drops the pick, null removes the rating.
  const handleRate = async (r: number | null) => {
    if (!user) { navigate('/Login'); return; }
    setRatingLoading(true);
    try {
      const res = await setRatingMut.mutateAsync(r);
      setUserRating(res.user_rating ?? 0); setAvgRating(res.average_rating); setRatingsCount(res.ratings_count);
      setPendingRating(0);
      toast.success(r === null ? 'הדירוג הוסר' : 'הדירוג נשמר');
    } catch {
      toast.error('שמירת הדירוג נכשלה. נסו שוב.');
    } finally { setRatingLoading(false); }
  };

  const handleComment = async () => {
    if (!user) { navigate('/Login'); return; }
    if (!commentText.trim()) return;
    setCommentLoading(true);
    try {
      const c = await addCommentMut.mutateAsync(commentText.trim());
      // The list is newest first.
      setComments(prev => [c, ...prev]);
      setCommentText('');
    } catch {
      toast.error('התגובה לא נשלחה. נסו שוב.');
    } finally { setCommentLoading(false); }
  };

  const handleDeleteComment = async (commentId: number) => {
    try {
      await delCommentMut.mutateAsync(commentId);
      setComments(prev => prev.filter(c => c.id !== commentId));
      toast.success('התגובה נמחקה');
    } catch {
      toast.error('המחיקה נכשלה. נסו שוב.');
    }
  };

  const handleSaveDesc = async () => {
    setSavingMedia(true);
    try {
      await api.publicTrips.updateMedia(tripId, {
        user_description: editDesc,
        points_of_interest: editPOI,
        recommended_stops: editRecommendedStops,
        ...practical,
      });
      refreshEverywhere();
      toast.success('השינויים נשמרו');
      setTrip(prev => prev ? {
        ...prev,
        user_description: editDesc,
        points_of_interest: editPOI,
        recommended_stops: editRecommendedStops,
        ...practical,
      } : prev);
      setEditMode(false);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'השמירה לא הצליחה'); } finally { setSavingMedia(false); }
  };

  const handleStopSearch = (q: string) => {
    setStopSearch(q);
    if (stopSearchTimeout.current) clearTimeout(stopSearchTimeout.current);
    if (!q.trim()) { setStopSearchResults([]); return; }
    setSearchingStops(true);
    stopSearchTimeout.current = setTimeout(async () => {
      try {
        const results = await api.locations.list({ search: q, limit: 8 });
        setStopSearchResults(filterOutExistingStops(results, editStops));
      } catch { /* intentional */ } finally { setSearchingStops(false); }
    }, 300);
  };

  const addStop = (poi: any) => {
    setEditStops(prev => [...prev, { id: Number.parseInt(poi.id), name: poi.name, category: poi.category, main_image: poi.main_image || null }]);
    setStopSearch('');
    setStopSearchResults([]);
  };

  const removeStop = (idx: number) => setEditStops(prev => prev.filter((_, i) => i !== idx));

  const moveStop = (idx: number, dir: -1 | 1) => {
    setEditStops(prev => {
      const arr = [...prev];
      const newIdx = idx + dir;
      if (newIdx < 0 || newIdx >= arr.length) return prev;
      [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
      return arr;
    });
  };

  const handleSaveStops = async () => {
    if (!editStops.length) return;
    setSavingStops(true);
    try {
      const updated = await api.publicTrips.updateStops(tripId, editStops.map(s => s.id));
      setTrip(updated);
      refreshEverywhere();
      toast.success('העצירות נשמרו');
      setEditMode(false);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'העצירות לא נשמרו'); } finally { setSavingStops(false); }
  };

  const handleRouteImageUpload = async (file: File) => {
    setUploadingRouteImage(true);
    try {
      const storageUrl = await api.locations.uploadPendingMedia(file);
      const img = await api.publicTrips.addImage(tripId, storageUrl);
      setRouteImages(prev => [...prev, img]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ההעלאה לא הצליחה');
    } finally { setUploadingRouteImage(false); }
  };

  const handleAddCommunityMedia = async (file: File, type: 'image' | 'video') => {
    setAddingMedia(true);
    try {
      const storageUrl = await api.locations.uploadPendingMedia(file);
      const result = await addMediaMut.mutateAsync({ url: storageUrl, media_type: type, caption: mediaCaption || undefined });
      setCommunityMedia(prev => [result, ...prev]);
      setShowAddMedia(false);
      setMediaCaption('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ההעלאה לא הצליחה');
    } finally { setAddingMedia(false); }
  };

  const handleDeleteCommunityMedia = async (mediaId: number) => {
    try {
      await delMediaMut.mutateAsync(mediaId);
      setCommunityMedia(prev => prev.filter(m => m.id !== mediaId));
    } catch { /* intentional */ }
  };

  const handleDeleteRouteImage = async (imageId: number) => {
    try {
      await api.publicTrips.deleteImage(tripId, imageId);
      setRouteImages(prev => prev.filter(i => i.id !== imageId));
    } catch { /* intentional */ }
  };

  const handleImageUpload = async (file: File) => {
    setUploadingImage(true);
    try {
      const storageUrl = await api.locations.uploadPendingMedia(file);
      await api.publicTrips.updateMedia(tripId, { image_url: storageUrl });
      setTrip(prev => prev ? { ...prev, image_url: storageUrl } : prev);
      refreshEverywhere();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ההעלאה לא הצליחה');
    } finally { setUploadingImage(false); }
  };

  const handleVideoUpload = async (file: File) => {
    setUploadingVideo(true);
    try {
      const storageUrl = await api.locations.uploadPendingMedia(file);
      await api.publicTrips.updateMedia(tripId, { video_url: storageUrl });
      setTrip(prev => prev ? { ...prev, video_url: storageUrl } : prev);
      refreshEverywhere();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ההעלאה לא הצליחה');
    } finally { setUploadingVideo(false); }
  };

  useSeo(
    trip ? { title: trip.title, description: trip.user_description || trip.description || undefined, image: trip.image_url || trip.locations?.[0]?.main_image }
    : notFound ? { title: 'המסלול לא נמצא', noindex: true } : null,
  );

  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Heebo, sans-serif', flexDirection: 'column', gap: 16 }}>
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#0d9e6e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}>
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
      <div style={{ color: '#64748b', fontSize: 14 }}>טוען מסלול...</div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );

  if (tripError && !notFound && !trip) return (
    <LoadError page message="המסלול לא נטען" busy={tripFetching} onRetry={() => { void refetchTrip(); }} />
  );

  if (notFound || !trip) return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', direction: 'rtl', fontFamily: 'Heebo, sans-serif' }}>
      <MapPinOff size={44} color="#94a3b8" strokeWidth={1.5} aria-hidden="true" />
      <div style={{ fontSize: 20, fontWeight: 700, marginTop: 12, color: '#1a2e2a' }}>המסלול לא נמצא</div>
      <div style={{ fontSize: 14, color: '#64748b', marginTop: 6, marginBottom: 24 }}>ייתכן שהמסלול הוסר או שהכתובת שגויה</div>
      <button onClick={() => navigate('/trips')} style={{ padding: '11px 24px', borderRadius: 14, border: 'none', background: '#0d9e6e', color: '#fff', fontFamily: 'Heebo, sans-serif', cursor: 'pointer', fontWeight: 700 }}>← חזור למסלולים</button>
    </div>
  );

  const validStops = trip.locations.filter(l => l.latitude && l.longitude);
  const pts = validStops.map(l => [l.latitude, l.longitude] as [number, number]);
  const start = validStops[0];
  const saved = !!trip.user_saved;
  const profile = profilePath(trip.creator_username, trip.user_id);
  const names = (known: (l: PublicTripLocation) => unknown) => trip.locations.filter(known).map(l => l.name).join(', ');
  // Known facts only: from the places' own data, and from the creator.
  const water = names(l => l.has_water), shade = names(l => l.has_shade), access = names(l => l.accessible);
  const facts = ([
    [CalendarDays, 'עונה מומלצת', seasonsText(trip.best_seasons), true],
    [Ticket, 'עלות', costText(trip.entry_cost), true],
    [CircleCheck, 'הזמנה מראש', trip.needs_booking == null ? null : trip.needs_booking ? 'צריך להזמין מקום מראש' : 'לא צריך להזמין', true],
    [RefreshCw, 'צורת המסלול', trip.is_circular == null ? null : trip.is_circular ? 'מעגלי' : 'לא מעגלי', true],
    [Droplets, 'מים', water, false],
    [Leaf, 'צל', shade, false],
    [Accessibility, 'נגישות', access && (trip.accessible === 'all' ? accessibleText('all') : access), false],
  ] as [LucideIcon, string, string | null, boolean][]).filter(([, , v]) => v);
  const chips = [
    trip.region && [MapPin, trip.region], groupLabel(trip.group_type) && [Users, groupLabel(trip.group_type)],
    hoursText(trip.total_duration_hours) && [Clock, hoursText(trip.total_duration_hours)], kmText(trip.total_distance_km) && [Car, kmText(trip.total_distance_km)],
  ].filter(Boolean) as [LucideIcon, string][];
  const paragraphs = [trip.user_description, trip.description].filter((p, i, all): p is string => !!p && all.indexOf(p) === i).map(plainText);

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', paddingBottom: 96, fontFamily: 'Heebo, sans-serif' }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      <div className="wide-on-desktop" style={{ maxWidth: 660, margin: '0 auto', padding: '0 16px' }}>
        <button type="button" onClick={() => (globalThis.history.length > 1 ? navigate(-1) : navigate('/trips'))}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 48, background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 700, color: '#475569', fontFamily: 'inherit', padding: 0 }}>
          <ChevronRight size={18} aria-hidden="true" /> חזרה
        </button>

        <header style={{ background: '#fff', borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.05)', marginBottom: 14 }}>
          <div style={{ position: 'relative', height: 'clamp(200px, 30vw, 340px)', background: 'linear-gradient(160deg, #0d9e6e 0%, #34d399 100%)' }}>
            <TripCover image={trip.image_url} stops={trip.locations} />
          </div>
          <div style={{ padding: 20 }}>
            <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.25, fontWeight: 800, color: C.ink, textWrap: 'balance' }}>{trip.title}</h1>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', marginTop: 10, fontSize: 14, fontWeight: 600, color: '#475569' }}>
              {trip.difficulty && <span style={{ fontWeight: 800, color: DIFF_COLOR[trip.difficulty] || C.muted }}>{trip.difficulty}</span>}
              {chips.map(([icon, text]) => <IconText key={text} icon={icon} size={15}>{text}</IconText>)}
              {splitStyles(trip.style).map(s => <span key={s} style={{ background: '#f1f5f9', borderRadius: 8, padding: '3px 10px', fontSize: 13 }}>{s}</span>)}
              {trip.planned_by === 'ai' && <IconText icon={Sparkles} size={15} color={C.purple}>תוכנן ע״י הסוכנים</IconText>}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
              <Link to={profile} aria-label={`הפרופיל של ${creatorName(trip)}`}
                style={{ width: 44, height: 44, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg,#0d9e6e,#34d399)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 16, fontWeight: 800, textDecoration: 'none' }}>
                {trip.creator_avatar ? <img src={trip.creator_avatar} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : creatorName(trip).charAt(0).toUpperCase()}
              </Link>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Link to={profile} style={{ fontSize: 15, fontWeight: 800, color: C.ink, textDecoration: 'none' }}>{creatorName(trip)}</Link><RouterBadge badge={trip.creator_badge} />
                <div style={{ fontSize: 13, color: C.muted, display: 'flex', flexWrap: 'wrap', gap: '2px 12px' }}>
                  <span>{new Date(trip.created_at).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                  {!!trip.views_count && <IconText icon={Eye} size={14}>{trip.views_count === 1 ? 'צפייה אחת' : `${trip.views_count.toLocaleString('he-IL')} צפיות`}</IconText>}
                  {ratingsCount > 0 && <span style={{ color: '#b45309', fontWeight: 700 }}>{avgRating.toFixed(1)} מתוך 5 ({ratingsCount === 1 ? 'דירוג אחד' : `${ratingsCount} דירוגים`})</span>}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
              {!isOwner && (
                <button type="button" onClick={handleSave} aria-pressed={saved} style={{ ...action, background: saved ? C.soft : '#047857', color: saved ? '#047857' : '#fff', borderColor: '#047857' }}>
                  <Bookmark size={17} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />{saved ? 'שמור אצלך' : 'שמירה'}
                </button>
              )}
              <button type="button" onClick={() => shareLink({ title: trip.title, url: `${globalThis.location.origin}/trips/${trip.id}` })} style={action}>
                <Share2 size={17} aria-hidden="true" />שיתוף
              </button>
              <button type="button" onClick={handleLike} disabled={likeLoading || isOwner} aria-pressed={liked}
                aria-label={isOwner ? `${likesCount} לייקים למסלול שלך` : `${liked ? 'ביטול הלייק' : 'לייק למסלול'} (${likesCount})`}
                style={{ ...action, color: liked ? '#dc2626' : action.color, borderColor: liked ? '#fca5a5' : C.line, cursor: isOwner ? 'default' : 'pointer' }}>
                <Heart size={17} aria-hidden="true" fill={liked ? 'currentColor' : 'none'} />{likesCount}
              </button>
            </div>
          </div>
        </header>
      </div>

      <div className="wide-on-desktop desk-split spaced" style={{ maxWidth: 660, margin: '0 auto', padding: '0 16px' }}>
        {(paragraphs.length > 0 || trip.points_of_interest || trip.recommended_stops) && (
          <section aria-label="על המסלול" style={card}>
            <h2 style={h2}>על המסלול</h2>
            {paragraphs.map(p => <p key={p} style={prose}>{p}</p>)}
            {trip.points_of_interest && <><h3 style={h3}>נקודות עניין</h3><p style={prose}>{trip.points_of_interest}</p></>}
            {trip.recommended_stops && <><h3 style={h3}>המלצות לעצירה</h3><p style={prose}>{trip.recommended_stops}</p></>}
          </section>
        )}

        {pts.length > 0 && (
          <div className="desk-side desk-map" style={{ marginBottom: 14, borderRadius: 16, overflow: 'hidden' }}>
            <div style={{ height: 280 }}>
              <MapContainer center={pts[0]} zoom={9} style={{ height: '100%', width: '100%', zIndex: 0 }} zoomControl attributionControl={false}>
                <BaseTileLayer />
                {pts.length > 1 && <Polyline positions={pts} pathOptions={{ color: '#0d9e6e', weight: 3.5, opacity: 0.9, dashArray: '10,6' }} />}
                {validStops.map((loc, i) => <StopMarker key={loc.id} loc={loc} index={i} />)}
                <FitBounds points={pts} />
              </MapContainer>
            </div>
          </div>
        )}

        <section aria-label="לוח הזמנים" style={card}>
          <h2 style={h2}>{trip.locations.length === 1 ? 'עצירה אחת' : `לוח הזמנים, ${trip.locations.length} עצירות`}</h2>
          <RouteTimeline stops={trip.locations} />
        </section>

        {facts.length > 0 && (
          <section aria-label="מידע מעשי" style={card}>
            <h2 style={h2}>מידע מעשי</h2>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
              {facts.map(([Icon, label, value]) => (
                <div key={label} style={{ display: 'flex', gap: 10 }}>
                  <Icon size={18} color={C.accent} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div><dt style={{ fontSize: 13, color: C.muted }}>{label}</dt><dd style={{ margin: 0, fontSize: 14, fontWeight: 700, color: C.ink, lineHeight: 1.5 }}>{value}</dd></div>
                </div>
              ))}
            </dl>
            {facts.some(([, , , fromCreator]) => fromCreator) && <p style={{ margin: '14px 0 0', fontSize: 13, color: C.muted }}>עונה, עלות, הזמנה וצורת המסלול נמסרו על ידי {creatorName(trip)}. כדאי לוודא לפני היציאה.</p>}
          </section>
        )}

        {start && (
          <section aria-label="הגעה לנקודת ההתחלה" style={card}>
            <h2 style={h2}>הגעה לנקודת ההתחלה</h2>
            <p style={{ ...prose, marginBottom: 12 }}>המסלול מתחיל ב{start.name}. פרטי החניה במקום לא רשומים אצלנו, ואפשר לחפש חניה קרובה במפה.</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <a href={`https://waze.com/ul?ll=${start.latitude},${start.longitude}&navigate=yes`} target="_blank" rel="noopener noreferrer" style={{ ...action, background: '#047857', borderColor: '#047857', color: '#fff' }}><Navigation size={17} aria-hidden="true" />Waze</a>
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${start.latitude},${start.longitude}`} target="_blank" rel="noopener noreferrer" style={action}><MapPin size={17} aria-hidden="true" />Google Maps</a>
              <a href={`https://www.google.com/maps/search/${encodeURIComponent('חניה')}/@${start.latitude},${start.longitude},15z`} target="_blank" rel="noopener noreferrer" style={action}><CircleParking size={17} aria-hidden="true" />חניה באזור</a>
              {validStops.length > 1 && <a href={googleMapsRouteUrl(validStops.map(l => ({ lat: l.latitude, lng: l.longitude }))) ?? undefined} target="_blank" rel="noopener noreferrer" style={action}><Car size={17} aria-hidden="true" />כל המסלול במפה</a>}
            </div>
          </section>
        )}

        <RouteWeather tripId={trip.id} cardStyle={card} />
        <RouteReports tripId={trip.id} cardStyle={card} />

        {trip.video_url && (
          <section aria-label="סרטון" style={{ ...card, padding: 0, overflow: 'hidden', background: '#0f172a' }}>
            <video controls style={{ width: '100%', maxHeight: 420, display: 'block' }} src={trip.video_url}><track kind="captions" /></video>
          </section>
        )}

        {/* ── Owner edit panel ──────────────────────────────────────────── */}
        {isOwner && (
          <div style={{ background: '#fff', borderRadius: 14, marginBottom: 14, boxShadow: '0 2px 16px rgba(0,0,0,0.06)', border: '2px solid #bbf7d0', overflow: 'hidden' }}>

            {/* Panel header */}
            <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#0d9e6e' }}><IconText icon={Pencil} size={15}>ניהול המסלול</IconText></div>
              <button onClick={() => setEditMode(v => !v)}
                style={{ padding: '6px 14px', border: '1.5px solid #0d9e6e', borderRadius: 10, background: editMode ? '#0d9e6e' : '#fff', color: editMode ? '#fff' : '#0d9e6e', fontWeight: 700, cursor: 'pointer', fontSize: 13, fontFamily: 'Heebo, sans-serif', transition: 'all 0.2s' }}>
                {editMode ? <IconText icon={ChevronUp}>סגור</IconText> : <IconText icon={ChevronDown}>ערוך</IconText>}
              </button>
            </div>

            {trip.review_status && !editMode && (
              <p style={{ margin: '0 20px 12px', fontSize: 13, lineHeight: 1.6, color: '#475569' }}>
                {trip.review_status === 'approved' ? 'המסלול אושר.' : 'המסלול מפורסם וממתין לאישור הצוות. אחרי האישור מתקבלים קרדיטים לתכנון AI.'}
              </p>
            )}

            {/* Status badges (collapsed) */}
            {!editMode && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', paddingInline: 20, paddingBottom: 16 }}>
                {[
                  { ok: !!trip.user_description, label: 'תיאור' },
                  { ok: !!trip.image_url, label: 'תמונה' },
                  { ok: !!trip.video_url, label: 'סרטון' },
                  { ok: !!trip.points_of_interest, label: 'נקודות עניין' },
                  { ok: trip.locations.length > 0, label: `${trip.locations.length} עצירות` },
                ].map(b => (
                  <span key={b.label} style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 16, background: b.ok ? '#f0fdf4' : '#f8fafc', color: b.ok ? '#16a34a' : '#94a3b8', border: `1px solid ${b.ok ? '#bbf7d0' : '#e2e8f0'}` }}>
                    <IconText icon={b.ok ? CircleCheck : Circle} size={12} gap={4}>{b.label}</IconText>
                  </span>
                ))}
              </div>
            )}

            {editMode && (
              <>
                {/* Tabs */}
                <div style={{ display: 'flex', borderTop: '1px solid #f1f5f9', borderBottom: '1px solid #f1f5f9' }}>
                  {([['content', 'תוכן'], ['stops', 'עצירות']] as const).map(([tab, label]) => (
                    <button key={tab} onClick={() => setEditTab(tab)}
                      style={{ flex: 1, padding: '12px 0', border: 'none', background: 'none', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', color: editTab === tab ? '#0d9e6e' : '#94a3b8', borderBottom: editTab === tab ? '2px solid #0d9e6e' : '2px solid transparent', transition: 'all 0.15s' }}>
                      {label}
                    </button>
                  ))}
                </div>

                {/* ── Content tab ── */}
                {editTab === 'content' && (
                  <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 16 }}>

                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>תיאור אישי</div>
                      <textarea value={editDesc} onChange={e => setEditDesc(e.target.value)}
                        placeholder="ספר על המסלול — מה מיוחד בו, מתי כדאי לבוא, טיפים..." rows={3}
                        style={{ width: '100%', padding: '11px 13px', borderRadius: 13, border: '1.5px solid #e2e8f0', fontSize: 13, fontFamily: 'Heebo, sans-serif', resize: 'vertical', outline: 'none', boxSizing: 'border-box', lineHeight: 1.65, transition: 'border-color 0.2s' }}
                        onFocus={e => e.currentTarget.style.borderColor = '#0d9e6e'}
                        onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'} />
                    </div>

                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>נקודות עניין מיוחדות</div>
                      <textarea value={editPOI} onChange={e => setEditPOI(e.target.value)}
                        placeholder="מפלים, תצפיות, עצים עתיקים — מה שכדאי לשים לב אליו..." rows={3}
                        style={{ width: '100%', padding: '11px 13px', borderRadius: 13, border: '1.5px solid #e2e8f0', fontSize: 13, fontFamily: 'Heebo, sans-serif', resize: 'vertical', outline: 'none', boxSizing: 'border-box', lineHeight: 1.65, transition: 'border-color 0.2s' }}
                        onFocus={e => e.currentTarget.style.borderColor = '#7c3aed'}
                        onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'} />
                    </div>

                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>עצירות מומלצות</div>
                      <textarea value={editRecommendedStops} onChange={e => setEditRecommendedStops(e.target.value)}
                        placeholder="היכן מומלץ לעצור ולהתעכב במסלול?" rows={3}
                        style={{ width: '100%', padding: '11px 13px', borderRadius: 13, border: '1.5px solid #e2e8f0', fontSize: 13, fontFamily: 'Heebo, sans-serif', resize: 'vertical', outline: 'none', boxSizing: 'border-box', lineHeight: 1.65, transition: 'border-color 0.2s' }}
                        onFocus={e => e.currentTarget.style.borderColor = '#7c3aed'}
                        onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'} />
                    </div>

                    <PracticalFields value={practical} onChange={setPractical} />

                    <button onClick={handleSaveDesc} disabled={savingMedia}
                      style={{ padding: '11px 24px', borderRadius: 12, border: 'none', background: savingMedia ? '#94a3b8' : '#0d9e6e', color: '#fff', fontFamily: 'Heebo, sans-serif', cursor: savingMedia ? 'default' : 'pointer', fontWeight: 700, fontSize: 14, alignSelf: 'flex-start' }}>
                      {savingMedia ? 'שומר...' : 'שמור תוכן'}
                    </button>

                    <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>תמונת שער</div>
                      <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }}
                        onChange={e => { const f = e.target.files?.[0]; if (f) handleImageUpload(f); }} />
                      {trip.image_url ? (
                        <div style={{ position: 'relative', borderRadius: 13, overflow: 'hidden', height: 130 }}>
                          <img src={trip.image_url} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} alt="" />
                          <button onClick={() => imageInputRef.current?.click()}
                            style={{ position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: 10, padding: '6px 16px', fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
                            <IconText icon={RefreshCw} size={13}>החלף תמונה</IconText>
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => imageInputRef.current?.click()}
                          onDragOver={e => { e.preventDefault(); setDragOverImage(true); }}
                          onDragLeave={() => setDragOverImage(false)}
                          onDrop={e => { e.preventDefault(); setDragOverImage(false); const f = e.dataTransfer.files[0]; if (f?.type.startsWith('image/')) handleImageUpload(f); }}
                          style={{ border: `2px dashed ${dragOverImage ? '#0d9e6e' : '#d1d5db'}`, borderRadius: 13, padding: '22px 16px', textAlign: 'center', background: dragOverImage ? '#f0fdf4' : '#fafafa', cursor: 'pointer', transition: 'all 0.2s', width: '100%' }}>
                          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Camera size={26} color="#94a3b8" strokeWidth={1.6} aria-hidden="true" /></div>
                          <div style={{ fontWeight: 700, color: '#374151', fontSize: 13 }}>{uploadingImage ? 'מעלה...' : 'גררו תמונה או לחצו'}</div>
                        </button>
                      )}

                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>סרטון מסלול</div>
                      <input ref={videoInputRef} type="file" accept="video/*" style={{ display: 'none' }}
                        onChange={e => { const f = e.target.files?.[0]; if (f) handleVideoUpload(f); }} />
                      {trip.video_url ? (
                        <div style={{ borderRadius: 13, overflow: 'hidden', background: '#0f172a' }}>
                          <video controls style={{ width: '100%', maxHeight: 180, display: 'block' }} src={trip.video_url}>
                            <track kind="captions" />
                          </video>
                          <button onClick={() => videoInputRef.current?.click()}
                            style={{ width: '100%', padding: '9px', border: 'none', background: '#1e293b', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 13 }}>
                            <IconText icon={RefreshCw} size={13}>החלף סרטון</IconText>
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => videoInputRef.current?.click()}
                          onDragOver={e => { e.preventDefault(); setDragOverVideo(true); }}
                          onDragLeave={() => setDragOverVideo(false)}
                          onDrop={e => { e.preventDefault(); setDragOverVideo(false); const f = e.dataTransfer.files[0]; if (f?.type.startsWith('video/')) handleVideoUpload(f); }}
                          style={{ border: `2px dashed ${dragOverVideo ? '#7c3aed' : '#d1d5db'}`, borderRadius: 13, padding: '22px 16px', textAlign: 'center', background: dragOverVideo ? '#faf5ff' : '#fafafa', cursor: 'pointer', transition: 'all 0.2s', width: '100%' }}>
                          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Video size={26} color="#94a3b8" strokeWidth={1.6} aria-hidden="true" /></div>
                          <div style={{ fontWeight: 700, color: '#374151', fontSize: 13 }}>{uploadingVideo ? 'מעלה...' : 'גררו סרטון או לחצו'}</div>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* ── Stops tab ── */}
                {editTab === 'stops' && (
                  <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 16 }}>

                    {/* Search box */}
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 8 }}>הוסף עצירה</div>
                      <div style={{ position: 'relative' }}>
                        <input value={stopSearch} onChange={e => handleStopSearch(e.target.value)}
                          placeholder="חפשו מקום לפי שם..."
                          style={{ width: '100%', padding: '11px 13px', borderRadius: 13, border: '1.5px solid #e2e8f0', fontSize: 14, fontFamily: 'Heebo, sans-serif', outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.2s' }}
                          onFocus={e => e.currentTarget.style.borderColor = '#0d9e6e'}
                          onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'} />
                        {searchingStops && (
                          <div style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="3" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                          </div>
                        )}
                      </div>
                      {stopSearchResults.length > 0 && (
                        <div style={{ marginTop: 6, borderRadius: 13, border: '1.5px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.1)' }}>
                          {stopSearchResults.map(poi => (
                            <button type="button" key={poi.id} onClick={() => addStop(poi)}
                              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9', background: '#fff', transition: 'background 0.15s', width: '100%', border: 'none', textAlign: 'right' }}
                              onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = '#f0fdf4'}
                              onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = '#fff'}>
                              {poi.main_image ? (
                                <img src={poi.main_image} alt="" loading="lazy" decoding="async" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                              ) : (
                                <div style={{ width: 36, height: 36, borderRadius: 8, background: '#f0fdf4', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><MapPin size={18} color="#0d9e6e" aria-hidden="true" /></div>
                              )}
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{poi.name}</div>
                                <div style={{ fontSize: 12, color: '#64748b' }}>{poi.category} · {poi.region}</div>
                              </div>
                              <Plus size={20} color="#0d9e6e" aria-hidden="true" style={{ flexShrink: 0 }} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Current stops list (draggable order) */}
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 8 }}>
                        <span>עצירות נוכחיות</span>
                        <span style={{ fontWeight: 400, color: '#64748b', marginRight: 6 }}>({editStops.length})</span>
                      </div>
                      {editStops.length === 0 && (
                        <div style={{ textAlign: 'center', padding: '24px', color: '#64748b', fontSize: 14, background: '#f8fafc', borderRadius: 12 }}>
                          אין עצירות — חפשו והוסיפו מקומות למסלול
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {editStops.map((stop, i) => (
                          <div key={`${stop.id}-${i}`}
                            style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#f8fafc', borderRadius: 13, padding: '10px 12px', border: '1.5px solid #e2e8f0' }}>
                            <div style={{ width: 26, height: 26, borderRadius: '50%', background: '#0d9e6e', color: '#fff', fontWeight: 800, fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</div>
                            {stop.main_image && (
                              <img src={stop.main_image} alt="" loading="lazy" decoding="async" style={{ width: 38, height: 38, borderRadius: 9, objectFit: 'cover', flexShrink: 0 }} />
                            )}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stop.name}</div>
                              <div style={{ fontSize: 11, color: '#64748b' }}>{stop.category}</div>
                            </div>
                            {/* Reorder buttons */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
                              <button onClick={() => moveStop(i, -1)} disabled={i === 0}
                                style={{ border: 'none', background: i === 0 ? '#f1f5f9' : '#e2e8f0', borderRadius: 6, width: 24, height: 22, cursor: i === 0 ? 'default' : 'pointer', color: i === 0 ? '#cbd5e1' : '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }} aria-label="הזז למעלה"><ChevronUp size={14} aria-hidden="true" /></button>
                              <button onClick={() => moveStop(i, 1)} disabled={i === editStops.length - 1}
                                style={{ border: 'none', background: i === editStops.length - 1 ? '#f1f5f9' : '#e2e8f0', borderRadius: 6, width: 24, height: 22, cursor: i === editStops.length - 1 ? 'default' : 'pointer', color: i === editStops.length - 1 ? '#cbd5e1' : '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }} aria-label="הזז למטה"><ChevronDown size={14} aria-hidden="true" /></button>
                            </div>
                            {/* Remove */}
                            <button onClick={() => removeStop(i)}
                              style={{ width: 28, height: 28, border: 'none', background: '#fee2e2', borderRadius: 8, color: '#ef4444', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, fontWeight: 700, flexShrink: 0 }}>×</button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <button onClick={handleSaveStops} disabled={savingStops || editStops.length === 0}
                      style={{ width: '100%', padding: '13px', borderRadius: 14, border: 'none', background: (savingStops || editStops.length === 0) ? '#94a3b8' : 'linear-gradient(135deg,#0d9e6e,#059669)', color: '#fff', fontFamily: 'Heebo, sans-serif', fontWeight: 800, fontSize: 15, cursor: (savingStops || editStops.length === 0) ? 'default' : 'pointer', transition: 'all 0.2s' }}>
                      {savingStops ? 'שומר מסלול...' : `שמור מסלול (${editStops.length} עצירות)`}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ── Route Images Gallery ─────────────────────────────────────── */}
        {(routeImages.length > 0 || isOwner) && (
          <div style={{ background: '#fff', borderRadius: 14, padding: '18px 20px', marginBottom: 14, boxShadow: '0 2px 16px rgba(0,0,0,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a' }}>
                גלריית תמונות מהמסלול
                {routeImages.length > 0 && <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500, marginRight: 6 }}>({routeImages.length})</span>}
              </div>
              {isOwner && (
                <>
                  <input ref={routeImageInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                    onChange={e => { Array.from(e.target.files || []).forEach(f => handleRouteImageUpload(f)); e.target.value = ''; }} />
                  <button onClick={() => routeImageInputRef.current?.click()} disabled={uploadingRouteImage}
                    style={{ padding: '7px 16px', borderRadius: 12, border: '1.5px solid #0d9e6e', background: '#f0fdf4', color: '#0d9e6e', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {uploadingRouteImage ? 'מעלה...' : '+ הוסף תמונות'}
                  </button>
                </>
              )}
            </div>

            {routeImages.length === 0 && isOwner && (
              <button type="button" style={{ border: '2px dashed #d1d5db', borderRadius: 14, padding: '28px 20px', textAlign: 'center', cursor: 'pointer', background: '#fafafa', width: '100%' }}
                onClick={() => routeImageInputRef.current?.click()}>
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Camera size={32} color="#94a3b8" strokeWidth={1.6} aria-hidden="true" /></div>
                <div style={{ fontWeight: 700, color: '#374151', fontSize: 14 }}>הוסף תמונות מהמסלול</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>שתפו את חוויות הטיול עם הקהילה</div>
              </button>
            )}

            {routeImages.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {routeImages.map((img) => (
                  <div key={img.id} style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', aspectRatio: '1' }}>
                    <button type="button" onClick={() => setSelectedGalleryImg(img.image_url)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', width: '100%', height: '100%', display: 'block' }}>
                      <img loading="lazy" decoding="async" src={img.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    </button>
                    {isOwner && (
                      <button onClick={e => { e.stopPropagation(); handleDeleteRouteImage(img.id); }}
                        style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: '50%', background: 'rgba(0,0,0,0.6)', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Lightbox ──────────────────────────────────────────────────── */}
        {selectedGalleryImg && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <button type="button" aria-label="סגור" onClick={() => setSelectedGalleryImg(null)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.9)', border: 'none', cursor: 'default', padding: 0 }} />
            <img src={selectedGalleryImg} alt="" style={{ maxWidth: '95vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: 12, position: 'relative', zIndex: 1 }} />
            <button onClick={() => setSelectedGalleryImg(null)}
              style={{ position: 'absolute', top: 16, right: 16, background: 'rgba(255,255,255,0.15)', border: 'none', borderRadius: '50%', width: 40, height: 40, color: '#fff', fontSize: 20, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
              ×
            </button>
          </div>
        )}

        {/* ── Community Media (any user can contribute) ───────────────── */}
        <div style={{ background: '#fff', borderRadius: 14, padding: '18px 20px', marginBottom: 14, boxShadow: '0 2px 16px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a' }}>
              תמונות וסרטונים מהקהילה
              {communityMedia.length > 0 && <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500, marginRight: 6 }}>({communityMedia.length})</span>}
            </div>
            {user && !isGuest && (
              <button onClick={() => setShowAddMedia(v => !v)}
                style={{ padding: '7px 14px', borderRadius: 12, border: '1.5px solid #7c3aed', background: showAddMedia ? '#7c3aed' : '#faf5ff', color: showAddMedia ? '#fff' : '#7c3aed', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                {showAddMedia ? 'סגור' : '+ הוסף'}
              </button>
            )}
          </div>

          {/* Add media panel */}
          {showAddMedia && user && !isGuest && (
            <div style={{ background: '#f8fafc', borderRadius: 14, padding: 16, marginBottom: 16, border: '1.5px solid #e2e8f0' }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                {(['image', 'video'] as const).map(t => (
                  <button key={t} onClick={() => setCommunityMediaTab(t)}
                    style={{ flex: 1, padding: '8px', borderRadius: 10, border: 'none', background: communityMediaTab === t ? '#7c3aed' : '#e2e8f0', color: communityMediaTab === t ? '#fff' : '#64748b', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                    {t === 'image' ? <IconText icon={ImageIcon}>תמונה</IconText> : <IconText icon={Video}>סרטון</IconText>}
                  </button>
                ))}
              </div>
              <input value={mediaCaption} onChange={e => setMediaCaption(e.target.value)}
                placeholder="כיתוב אופציונלי..."
                style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #e2e8f0', fontSize: 13, fontFamily: 'Heebo, sans-serif', outline: 'none', boxSizing: 'border-box', marginBottom: 10 }} />
              <input ref={communityImageRef} type="file" accept="image/*" style={{ display: 'none' }}
                onChange={e => { const f = e.target.files?.[0]; if (f) { handleAddCommunityMedia(f, 'image'); } e.target.value = ''; }} />
              <input ref={communityVideoRef} type="file" accept="video/*" style={{ display: 'none' }}
                onChange={e => { const f = e.target.files?.[0]; if (f) { handleAddCommunityMedia(f, 'video'); } e.target.value = ''; }} />
              {(() => {
                const uploadMediaType = communityMediaTab === 'image' ? 'תמונה' : 'סרטון';
                const uploadLabel = addingMedia ? 'מעלה...' : `העלאת ${uploadMediaType}`;
                const handleUploadClick = () => {
                  if (communityMediaTab === 'image') { communityImageRef.current?.click(); }
                  else { communityVideoRef.current?.click(); }
                };
                return (
                  <button onClick={handleUploadClick} disabled={addingMedia}
                    style={{ width: '100%', padding: '11px', borderRadius: 12, border: 'none', background: addingMedia ? '#94a3b8' : '#7c3aed', color: '#fff', fontWeight: 700, cursor: addingMedia ? 'default' : 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}>
                    {uploadLabel}
                  </button>
                );
              })()}
            </div>
          )}

          {/* Media grid */}
          {communityMedia.length === 0 && !showAddMedia && (
            <div style={{ textAlign: 'center', padding: '20px 0', color: '#64748b', fontSize: 13 }}>
              {user && !isGuest ? 'היו הראשונים לשתף תמונה מהמסלול הזה!' : 'אין עדיין תמונות מהקהילה'}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {communityMedia.map(m => (
              <div key={m.id} style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid #f1f5f9' }}>
                {/* Uploader info */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: '#f8fafc', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {m.avatar_url
                      ? <img loading="lazy" decoding="async" src={m.avatar_url} style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }} alt="" />
                      : <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#7c3aed', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 }}>{nameOf(m).charAt(0).toUpperCase()}</div>
                    }
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{nameOf(m)}<RouterBadge badge={m.author_badge} size={10} /></div>
                      {m.caption && <div style={{ fontSize: 11, color: '#64748b' }}>{m.caption}</div>}
                    </div>
                  </div>
                  {user && (Number(user.id) === m.user_id || Number(user.id) === trip?.user_id) && (
                    <button onClick={() => handleDeleteCommunityMedia(m.id)}
                      style={{ background: '#fee2e2', border: 'none', borderRadius: 8, width: 26, height: 26, color: '#ef4444', cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>×</button>
                  )}
                </div>
                {m.media_type === 'image'
                  ? <button type="button" onClick={() => setSelectedGalleryImg(m.url)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', width: '100%', display: 'block' }}>
                      <img loading="lazy" decoding="async" src={m.url} alt={m.caption || ''}
                        style={{ width: '100%', maxHeight: 280, objectFit: 'cover', display: 'block' }} />
                    </button>
                  : <video src={m.url} controls style={{ width: '100%', maxHeight: 280, display: 'block', background: '#000' }}>
                      <track kind="captions" />
                    </video>
                }
              </div>
            ))}
          </div>
        </div>

        {/* ── Rate this trip ────────────────────────────────────────────── */}
        <div style={{ background: '#fff', borderRadius: 14, padding: '18px 20px', marginBottom: 14, boxShadow: '0 2px 16px rgba(0,0,0,0.06)' }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginBottom: 12 }}>{isOwner ? 'דירוג המסלול שלך' : 'דרגו את המסלול'}</div>
          {isAuth ? (
            <div>
              {isOwner ? ratingsCount > 0 && <StarRating value={avgRating} readonly size={28} /> : <StarRating value={pendingRating || userRating} onChange={setPendingRating} readonly={ratingLoading} size={32} />}
              {pendingRating > 0 && pendingRating !== userRating ? (
                <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => handleRate(pendingRating)} disabled={ratingLoading} aria-busy={ratingLoading}
                    style={{ padding: '8px 16px', borderRadius: 10, border: 'none', background: '#0d9e6e', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {ratingLoading && <Spinner size={12} />} שמור דירוג {pendingRating}/5
                  </button>
                  <button type="button" onClick={() => setPendingRating(0)} disabled={ratingLoading}
                    style={{ padding: '8px 14px', borderRadius: 10, border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                    ביטול
                  </button>
                </div>
              ) : userRating > 0 && (
                <div style={{ marginTop: 8, display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span style={{ fontSize: 13, color: '#0d9e6e', fontWeight: 700 }}>הדירוג שלך: {userRating}/5</span>
                  <button type="button" onClick={() => handleRate(null)} disabled={ratingLoading}
                    style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', padding: '4px 6px', display: 'flex', alignItems: 'center', gap: 4 }}>
                    {ratingLoading && <Spinner size={11} />} הסר דירוג
                  </button>
                </div>
              )}
              <div style={{ marginTop: 6, fontSize: 12, color: '#64748b' }}>
                {ratingsCount > 0 ? `ממוצע ${avgRating.toFixed(1)} · ${ratingsCount === 1 ? 'דירוג אחד' : `${ratingsCount} דירוגים`}` : 'עדיין אין דירוגים'}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 13, color: '#64748b' }}>
              <button onClick={() => navigate('/Login')} style={{ color: '#0d9e6e', fontWeight: 700, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 13 }}>התחברו</button> כדי לדרג
            </div>
          )}
        </div>

        {/* ── Comments ──────────────────────────────────────────────────── */}
        <div style={{ background: '#fff', borderRadius: 14, padding: '18px 20px', boxShadow: '0 2px 16px rgba(0,0,0,0.06)' }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            תגובות {comments.length > 0 && <span style={{ background: '#f0fdf4', color: '#0d9e6e', borderRadius: 16, padding: '2px 10px', fontSize: 13, fontWeight: 700 }}>{comments.length}</span>}
          </div>

          {/* Add comment */}
          {isAuth ? (
            <div style={{ marginBottom: 20, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'linear-gradient(135deg,#0d9e6e,#34d399)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: '#fff', fontWeight: 800, flexShrink: 0, marginTop: 2 }}>
                {(user as any).avatar_url ? <img loading="lazy" decoding="async" src={(user as any).avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : ((user as any).username || 'U').charAt(0).toUpperCase()}
              </div>
              <div style={{ flex: 1 }}>
                <textarea
                  ref={commentInputRef}
                  aria-label="תגובה על המסלול"
                  disabled={commentLoading}
                  value={commentText}
                  onChange={e => setCommentText(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleComment())}
                  placeholder="כתבו תגובה על המסלול..."
                  rows={2}
                  style={{ width: '100%', padding: '11px 14px', borderRadius: 14, border: '1.5px solid #e2e8f0', fontSize: 14, fontFamily: 'Heebo, sans-serif', resize: 'none', outline: 'none', boxSizing: 'border-box', lineHeight: 1.6, transition: 'border-color 0.2s' }}
                  onFocus={e => e.currentTarget.style.borderColor = '#0d9e6e'}
                  onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <div style={{ fontSize: 12, color: '#64748b' }}>Enter לשליחה · Shift+Enter לשורה חדשה</div>
                  <button type="button" onClick={handleComment} disabled={commentLoading || !commentText.trim()} aria-busy={commentLoading}
                    style={{ padding: '8px 20px', borderRadius: 11, border: 'none', background: commentText.trim() ? 'linear-gradient(135deg,#0d9e6e,#059669)' : '#e2e8f0', color: commentText.trim() ? '#fff' : '#94a3b8', fontFamily: 'Heebo, sans-serif', cursor: commentText.trim() ? 'pointer' : 'default', fontWeight: 700, fontSize: 13, transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {commentLoading ? <><Spinner size={12} /> שולח...</> : 'פרסם תגובה'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: 16, textAlign: 'center', padding: '14px', background: '#f8fafc', borderRadius: 13, fontSize: 14, color: '#64748b' }}>
              <button onClick={() => navigate('/Login')} style={{ color: '#0d9e6e', fontWeight: 800, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}>התחברו</button> כדי להגיב על המסלול
            </div>
          )}

          {/* Comments list */}
          {comments.length === 0 && (
            <div style={{ textAlign: 'center', padding: '28px 0', color: '#64748b', fontSize: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><MessageCircle size={36} color="#94a3b8" strokeWidth={1.6} aria-hidden="true" /></div>
              <div>אין תגובות עדיין — היו הראשונים!</div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {comments.map(c => (
              <div key={c.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <button type="button" aria-label={`הפרופיל של ${nameOf(c)}`}
                  onClick={() => navigate(profilePath(c.username, c.user_id))}
                  style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg,#0d9e6e,#34d399)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#fff', fontWeight: 800, cursor: 'pointer', border: 'none', padding: 0 }}>
                  {c.avatar_url ? <img loading="lazy" decoding="async" src={c.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : nameOf(c).charAt(0).toUpperCase()}
                </button>
                <div style={{ flex: 1 }}>
                  <div style={{ background: '#f8fafc', borderRadius: '4px 14px 14px 14px', padding: '10px 14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5, flexWrap: 'wrap' }}>
                      <button type="button"
                        onClick={() => navigate(profilePath(c.username, c.user_id))}
                        style={{ fontSize: 13, fontWeight: 800, color: '#0f172a', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
                        {nameOf(c)}
                      </button>
                      <RouterBadge badge={c.author_badge} size={10} />
                      <span style={{ fontSize: 11, color: '#64748b' }}>{new Date(c.created_at).toLocaleDateString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      {user && (Number(user.id) === c.user_id || (user as any).is_admin) && (
                        <ConfirmDelete label="מחק תגובה" onConfirm={() => handleDeleteComment(c.id)} style={{ marginRight: 'auto' }} />
                      )}
                    </div>
                    <div style={{ fontSize: 14, color: '#374151', lineHeight: 1.6 }}>{c.content}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}