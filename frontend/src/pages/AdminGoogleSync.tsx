/**
 * AdminGoogleSync.tsx — manual Google Places refresh for locations (admin only).
 *
 * Pulls Google's rating, details (opening hours / website / phone) and photos. Photos are only
 * added to places that have none. Runs in batches against /api/admin/locations/enrich: the page
 * keeps calling with the returned cursor, so it can show progress, be stopped and be resumed.
 * Every place refreshed is a billed Google call, so a bulk run asks for confirmation first.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleAlert, Clock, Image, Info, RefreshCw, Search, Square, Star, TriangleAlert } from 'lucide-react';
import {
  api, type GoogleSyncPart, type GoogleSyncResult, type GoogleSyncScope, type GoogleSyncStatus, type POI,
} from '../api';
import { useAuth } from '../context/AuthContext';
import { askConfirm } from '../utils/confirm';

const GREEN = '#0d9e6e';
const font = 'Heebo, sans-serif';
const card: CSSProperties = { background: '#fff', borderRadius: 16, padding: '18px 20px', boxShadow: '0 4px 20px rgba(0,0,0,0.06)', marginBottom: 18 };
const h2: CSSProperties = { fontSize: 16, fontWeight: 800, color: '#0f172a', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 };
const muted: CSSProperties = { fontSize: 12, color: '#64748b' };

const PARTS: { key: GoogleSyncPart; label: string; hint: string }[] = [
  { key: 'rating', label: 'דירוג Google', hint: 'ציון ומספר מדרגים' },
  { key: 'details', label: 'פרטים', hint: 'שעות פתיחה, אתר, טלפון' },
  { key: 'photos', label: 'תמונות', hint: 'רק למקומות בלי תמונה' },
];

const SCOPES: { key: GoogleSyncScope; label: string }[] = [
  { key: 'never_synced', label: 'רק מקומות שלא סונכרנו מעולם' },
  { key: 'stale', label: 'מקומות שלא סונכרנו מעל X ימים' },
  { key: 'missing_photos', label: 'רק מקומות בלי תמונות' },
  { key: 'all', label: 'כל המקומות' },
];

const STATUS_LABEL: Record<GoogleSyncResult['status'], string> = { updated: 'עודכן', not_found: 'לא נמצא', error: 'שגיאה' };

interface Totals { done: number; updated: number; not_found: number; errors: number; photos_added: number; changed: number; cleared: number }
const ZERO: Totals = { done: 0, updated: 0, not_found: 0, errors: 0, photos_added: 0, changed: 0, cleared: 0 };

function describeResult(r: GoogleSyncResult): string {
  if (r.status === 'error') return r.error ?? 'שגיאה';
  if (r.sharedWith) return `המקום ב-Google כבר משויך ל"${r.sharedWith.name}" (#${r.sharedWith.id}) — לא שויך כאן`;
  if (r.placeIdCleared) return 'המזהה הקודם הצביע על מקום רחוק — נמחק';
  if (r.status === 'not_found') return 'לא נמצא מקום מתאים ב-Google בטווח 3 ק"מ';
  const bits: string[] = [];
  if (r.rating != null) bits.push(`★ ${r.rating.toFixed(1)} (${(r.ratingCount ?? 0).toLocaleString('he-IL')})`);
  else if (r.rating === null) bits.push('אין דירוג ב-Google');
  if (r.photosAdded) bits.push(`${r.photosAdded} תמונות נוספו`);
  if (r.placeIdChanged) bits.push('מזהה Google עודכן');
  return bits.join(' · ') || 'עודכן';
}

function Stat({ icon, label, value, warn }: Readonly<{ icon: ReactNode; label: string; value: number | string; warn?: boolean }>) {
  return (
    <div style={{ flex: '1 1 130px', background: warn ? 'rgba(245,158,11,0.18)' : 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 12, textAlign: 'center', color: '#fff' }}>
      <div style={{ display: 'flex', justifyContent: 'center', opacity: 0.85 }}>{icon}</div>
      <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{value}</div>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>{label}</div>
    </div>
  );
}

function Btn({ children, onClick, disabled, kind = 'primary' }: Readonly<{ children: ReactNode; onClick: () => void; disabled?: boolean; kind?: 'primary' | 'ghost' | 'danger' }>) {
  const colors = { primary: { bg: GREEN, fg: '#fff', bd: GREEN }, ghost: { bg: '#fff', fg: '#334155', bd: '#e2e8f0' }, danger: { bg: '#fff', fg: '#dc2626', bd: '#fecaca' } }[kind];
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 10, border: `1.5px solid ${colors.bd}`, background: colors.bg, color: colors.fg, fontWeight: 700, fontSize: 13, fontFamily: font, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1 }}>
      {children}
    </button>
  );
}

function ResultRow({ r }: Readonly<{ r: GoogleSyncResult }>) {
  const color = r.status === 'error' ? '#dc2626' : r.status === 'not_found' || r.placeIdCleared ? '#b45309' : '#0f766e';
  return (
    <tr style={{ borderTop: '1px solid #f1f5f9' }}>
      <td style={{ padding: '7px 6px', ...muted }}>{r.id}</td>
      <td style={{ padding: '7px 6px', fontWeight: 600, color: '#0f172a' }}>{r.name}</td>
      <td style={{ padding: '7px 6px', color, fontWeight: 700, whiteSpace: 'nowrap' }}>{STATUS_LABEL[r.status]}</td>
      <td style={{ padding: '7px 6px', color: '#475569' }}>{describeResult(r)}</td>
    </tr>
  );
}

export default function AdminGoogleSync() {
  const navigate = useNavigate();
  const { user, isLoading } = useAuth();
  const isAdmin = Boolean(user && 'is_admin' in user && user.is_admin);

  const [status, setStatus] = useState<GoogleSyncStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [parts, setParts] = useState<GoogleSyncPart[]>(['rating', 'details', 'photos']);
  const [scope, setScope] = useState<GoogleSyncScope>('never_synced');
  const [staleDays, setStaleDays] = useState(30);

  const [running, setRunning] = useState(false);
  const [totals, setTotals] = useState<Totals>(ZERO);
  const [resumeAfter, setResumeAfter] = useState<number | null>(null);
  const [runError, setRunError] = useState('');
  const [log, setLog] = useState<GoogleSyncResult[]>([]);
  const [showAllLog, setShowAllLog] = useState(false);
  const stopRef = useRef(false);

  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<POI[]>([]);
  const [single, setSingle] = useState<Record<number, GoogleSyncResult | 'loading'>>({});

  useEffect(() => {
    if (!isLoading && !isAdmin) navigate('/');
  }, [isLoading, isAdmin, navigate]);

  const loadStats = useCallback(() => {
    api.admin.googleSyncStats().then(setStatus).catch(e => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(() => { if (isAdmin) loadStats(); }, [isAdmin, loadStats]);
  useEffect(() => () => { stopRef.current = true; }, []);

  const s = status?.stats;
  const estimate = !s ? null
    : scope === 'all' ? s.total
    : scope === 'never_synced' ? s.never_synced
    : scope === 'missing_photos' ? s.missing_photos
    : staleDays === 30 ? s.never_synced + s.stale_30d : null;

  const togglePart = (p: GoogleSyncPart) =>
    setParts(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]);

  const run = async (afterId: number) => {
    if (!parts.length) return;
    if (afterId === 0) {
      const n = estimate == null ? 'מספר לא ידוע של' : estimate.toLocaleString('he-IL');
      if (!(await askConfirm({ title: `לרענן ${n} מקומות מול Google?`, message: 'כל מקום הוא קריאה בתשלום ל-Google Places.', confirmText: 'רענון' }))) return;
      setTotals(ZERO);
      setLog([]);
    }
    stopRef.current = false;
    setRunning(true);
    setRunError('');
    let cursor: number | null = afterId;
    try {
      while (cursor !== null && !stopRef.current) {
        const batch = await api.admin.googleSyncBatch({ parts, scope, staleDays, afterId: cursor });
        const sm = batch.summary;
        setTotals(t => ({
          done: t.done + sm.total, updated: t.updated + sm.updated, not_found: t.not_found + sm.not_found,
          errors: t.errors + sm.errors, photos_added: t.photos_added + sm.photos_added,
          changed: t.changed + sm.place_ids_changed, cleared: t.cleared + sm.place_ids_cleared,
        }));
        setLog(prev => [...batch.results, ...prev].slice(0, 2000));
        cursor = batch.nextAfterId;
        setResumeAfter(cursor);
        // Stop early when Google itself fails for a whole batch (quota, bad key, ...)
        if (sm.total > 0 && sm.errors === sm.total) {
          setRunError(`כל המקומות בקבוצה האחרונה נכשלו: ${batch.results[0]?.error ?? ''}. הריצה נעצרה.`);
          break;
        }
      }
    } catch (e) {
      setRunError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
      loadStats();
    }
  };

  const search = async () => {
    if (!query.trim()) return;
    setMatches(await api.locations.list({ search: query.trim(), limit: 8 }).catch(() => []));
  };

  const refreshOne = async (id: number) => {
    setSingle(m => ({ ...m, [id]: 'loading' }));
    try {
      const batch = await api.admin.googleSyncBatch({ parts: parts.length ? parts : ['rating'], locationId: id });
      setSingle(m => ({ ...m, [id]: batch.results[0] }));
      loadStats();
    } catch (e) {
      setSingle(m => ({ ...m, [id]: { id, name: '', status: 'error', error: e instanceof Error ? e.message : String(e) } }));
    }
  };

  if (isLoading || !isAdmin) return null;

  const problemLog = log.filter(r => r.status !== 'updated' || r.placeIdCleared);
  const shownLog = showAllLog ? log : problemLog;
  const progress = estimate ? Math.min(100, Math.round((totals.done / estimate) * 100)) : null;

  return (
    <div style={{ background: '#f8fafc', minHeight: '100vh', direction: 'rtl', fontFamily: font }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(160deg, #0f172a 0%, #1e293b 100%)' }}>
        <div style={{ maxWidth: 960, margin: '0 auto', padding: '32px 20px 44px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <button type="button" onClick={() => navigate('/Admin')} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: 12, padding: '8px 14px', cursor: 'pointer', color: '#fff', fontSize: 13, fontWeight: 700, fontFamily: font }}>
              ← פאנל ניהול
            </button>
            <div style={{ textAlign: 'right' }}>
              <h1 style={{ color: '#fff', fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>סנכרון Google Places</h1>
              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, margin: 0 }}>
                {s?.last_synced_at ? `סנכרון אחרון: ${new Date(s.last_synced_at).toLocaleString('he-IL')}` : 'עוד לא בוצע סנכרון'}
              </p>
            </div>
          </div>
          {s && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Stat icon={<Star size={20} />} label="עם דירוג Google" value={`${s.with_google_rating}/${s.total}`} />
              <Stat icon={<Clock size={20} />} label="לא סונכרנו מעולם" value={s.never_synced} />
              <Stat icon={<RefreshCw size={20} />} label="ישנים מ-30 יום" value={s.stale_30d} />
              <Stat icon={<Image size={20} />} label="בלי תמונות" value={s.missing_photos} />
              <Stat icon={<TriangleAlert size={20} />} label="מזהה Google משותף" value={s.shared_place_id} warn={s.shared_place_id > 0} />
            </div>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 960, margin: '-20px auto 0', padding: '0 16px 60px' }}>
        {loadError && <div style={{ ...card, color: '#dc2626' }}>שגיאה בטעינה: {loadError}</div>}
        {status && !status.configured && (
          <div style={{ ...card, color: '#b45309', display: 'flex', gap: 8 }}><CircleAlert size={18} /> GOOGLE_PLACES_API_KEY לא מוגדר בשרת — אי אפשר לסנכרן.</div>
        )}
        {s && s.shared_place_id > 0 && (
          <div style={{ ...card, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', gap: 10, fontSize: 13, color: '#78350f' }}>
            <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              {s.shared_place_id} מקומות חולקים מזהה Google עם מקום אחר — לרוב התאמה שגויה ממילוי קודם.
              בזמן הסנכרון כל מזהה נבדק מול המיקום שלנו: אם המקום ב-Google רחוק מ-3 ק"מ, מתבצע חיפוש מחדש,
              ואם לא נמצא מקום מתאים — המזהה ונתוני Google שלו נמחקים, כדי שלא יוצג דירוג של מקום אחר.
            </div>
          </div>
        )}

        {/* Bulk refresh */}
        <div style={card}>
          <h2 style={h2}><RefreshCw size={18} color={GREEN} /> רענון קבוצתי</h2>

          <div style={{ ...muted, fontWeight: 700, marginBottom: 6 }}>מה לרענן</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            {PARTS.map(p => {
              const on = parts.includes(p.key);
              return (
                <label key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 12, border: `1.5px solid ${on ? GREEN : '#e2e8f0'}`, background: on ? '#f0fdf8' : '#fff', cursor: running ? 'default' : 'pointer' }}>
                  <input type="checkbox" checked={on} disabled={running} onChange={() => togglePart(p.key)} style={{ accentColor: GREEN }} />
                  <span><span style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>{p.label}</span><br /><span style={muted}>{p.hint}</span></span>
                </label>
              );
            })}
          </div>

          <div style={{ ...muted, fontWeight: 700, marginBottom: 6 }}>אילו מקומות</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
            {SCOPES.map(sc => (
              <label key={sc.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#0f172a' }}>
                <input type="radio" name="scope" checked={scope === sc.key} disabled={running} onChange={() => { setScope(sc.key); setResumeAfter(null); }} style={{ accentColor: GREEN }} />
                {sc.key === 'stale'
                  ? <>מקומות שלא סונכרנו מעל <input type="number" min={1} max={3650} value={staleDays} disabled={running}
                      onChange={e => { setStaleDays(Math.max(1, Number(e.target.value) || 1)); setResumeAfter(null); }}
                      style={{ width: 60, padding: '3px 6px', border: '1.5px solid #e2e8f0', borderRadius: 8, fontFamily: font }} /> ימים</>
                  : sc.label}
              </label>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {!running && <Btn onClick={() => run(0)} disabled={!parts.length || !status?.configured}><RefreshCw size={15} /> התחל רענון{estimate == null ? '' : ` (${estimate.toLocaleString('he-IL')})`}</Btn>}
            {!running && resumeAfter !== null && totals.done > 0 && <Btn kind="ghost" onClick={() => run(resumeAfter)}>המשך מאיפה שעצרנו</Btn>}
            {running && <Btn kind="danger" onClick={() => { stopRef.current = true; }}><Square size={14} /> עצור אחרי הקבוצה הנוכחית</Btn>}
            <span style={muted}>כל מקום = קריאה בתשלום ל-Google. תמונות קיימות לא מוחלפות.</span>
          </div>

          {(running || totals.done > 0) && (
            <div style={{ marginTop: 16 }}>
              {progress !== null && (
                <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden', marginBottom: 8 }}>
                  <div style={{ width: `${progress}%`, height: '100%', background: GREEN, transition: 'width 0.3s' }} />
                </div>
              )}
              <div style={{ fontSize: 13, color: '#334155', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <span><b>{totals.done}</b> עובדו{estimate ? ` מתוך ~${estimate}` : ''}</span>
                <span style={{ color: '#0f766e' }}><b>{totals.updated}</b> עודכנו</span>
                <span style={{ color: '#b45309' }}><b>{totals.not_found}</b> לא נמצאו</span>
                <span style={{ color: '#dc2626' }}><b>{totals.errors}</b> שגיאות</span>
                <span><b>{totals.photos_added}</b> תמונות נוספו</span>
                <span><b>{totals.changed}</b> מזהים עודכנו</span>
                <span><b>{totals.cleared}</b> מזהים שגויים נמחקו</span>
                {running && <span style={{ color: GREEN, fontWeight: 700 }}>רץ…</span>}
              </div>
            </div>
          )}
          {runError && <div style={{ marginTop: 10, color: '#dc2626', fontSize: 13 }}>{runError}</div>}
        </div>

        {/* Single place */}
        <div style={card}>
          <h2 style={h2}><Search size={18} color={GREEN} /> רענון מקום בודד</h2>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') search(); }}
              placeholder="שם המקום..." style={{ flex: 1, border: '1.5px solid #e2e8f0', borderRadius: 10, padding: '9px 12px', fontSize: 14, fontFamily: font, outline: 'none' }} />
            <Btn kind="ghost" onClick={search}><Search size={15} /> חפשו</Btn>
          </div>
          <div style={{ ...muted, marginBottom: 8 }}>ירוענן לפי הסימון ב"מה לרענן" למעלה.</div>
          {matches.map(m => {
            const id = Number(m.id);
            const res = single[id];
            return (
              <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid #f1f5f9' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a' }}>{m.name}</div>
                  <div style={muted}>{m.category}{m.region ? ` · ${m.region}` : ''}</div>
                  {res && res !== 'loading' && (
                    <div style={{ fontSize: 12, marginTop: 2, color: res.status === 'updated' && !res.placeIdCleared ? '#0f766e' : res.status === 'error' ? '#dc2626' : '#b45309' }}>
                      {STATUS_LABEL[res.status]} — {describeResult(res)}
                    </div>
                  )}
                </div>
                <Btn kind="ghost" onClick={() => refreshOne(id)} disabled={res === 'loading' || !status?.configured}>
                  <RefreshCw size={14} /> {res === 'loading' ? 'מרענן…' : 'רענן'}
                </Btn>
              </div>
            );
          })}
        </div>

        {/* Log */}
        {log.length > 0 && (
          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={h2}>{showAllLog ? 'כל התוצאות' : 'דורש תשומת לב'} ({shownLog.length})</h2>
              <Btn kind="ghost" onClick={() => setShowAllLog(v => !v)}>{showAllLog ? 'רק בעיות' : 'הצג הכל'}</Btn>
            </div>
            {shownLog.length === 0 ? <div style={muted}>אין בעיות.</div> : (
              <div style={{ maxHeight: 420, overflow: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'right' }}>
                  <tbody>{shownLog.map((r, i) => <ResultRow key={`${i}-${r.id}`} r={r} />)}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
