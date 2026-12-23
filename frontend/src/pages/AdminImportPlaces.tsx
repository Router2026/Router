// Admin: add many places at once from a list of Google Maps links (or place names).
//
// 1. Paste links (one per line, or share texts from the app) and read them: each one is resolved
//    on the server (name, pin, possible duplicates), three at a time.
// 2. Check the list: name, category and difficulty per place (or for all at once). Places that
//    may already exist, repeat an earlier line, or failed are left out by default.
// 3. Add: the chosen places go straight onto the map (approved), in one request.

import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type BulkCreateResult, type ResolvedPlace } from '../api';
import { useAuth } from '../context/AuthContext';
import { CATEGORIES } from '../utils/constants';
import { repeatsInList, splitEntries } from '../utils/placeImport';

const DIFFICULTIES = ['קל - משפחות', 'קל', 'בינוני', 'מאתגר', 'קשה', 'אקסטרים'];
const MAX_ENTRIES = 100;
const PARALLEL = 3;

interface Row {
  key: number;
  input: string;
  status: 'waiting' | 'loading' | 'ok' | 'error';
  error?: string;
  place?: ResolvedPlace;
  name: string;
  category: string;
  difficulty: string;
  include: boolean;
  /** Set after adding: the new place, or the existing one it was skipped for. */
  createdId?: number;
  skippedFor?: { id: number; name: string };
}

const font = 'Heebo, sans-serif';
const card: React.CSSProperties = { background: '#fff', borderRadius: 16, padding: 16, boxShadow: '0 2px 12px rgba(0,0,0,0.05)', marginBottom: 14 };
const selectStyle: React.CSSProperties = { border: '1.5px solid #e2e8f0', borderRadius: 10, padding: '7px 10px', fontSize: 13, fontFamily: font, background: '#fff' };
const primary = (enabled: boolean): React.CSSProperties => ({
  border: 'none', borderRadius: 12, padding: '11px 18px', fontSize: 14, fontWeight: 800, fontFamily: font,
  background: enabled ? '#0d9e6e' : '#e2e8f0', color: enabled ? '#fff' : '#94a3b8', cursor: enabled ? 'pointer' : 'not-allowed',
});

const isLikelyDuplicate = (p?: ResolvedPlace) => !!p?.existing.some(e => e.level !== 'nearby');

export default function AdminImportPlaces() {
  const navigate = useNavigate();
  const { user, isLoading } = useAuth();
  const isAdmin = !!(user as unknown as Record<string, unknown> | null)?.is_admin;

  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<{ created: number; skipped: number } | null>(null);
  const [allCategory, setAllCategory] = useState(CATEGORIES[0].id);
  const [allDifficulty, setAllDifficulty] = useState('');
  const nextKey = useRef(1);

  useEffect(() => {
    if (!isLoading && !isAdmin) navigate('/');
  }, [isLoading, isAdmin, navigate]);

  const update = (key: number, patch: Partial<Row>) =>
    setRows(prev => prev.map(r => (r.key === key ? { ...r, ...patch } : r)));

  const resolveRow = async (row: Row) => {
    update(row.key, { status: 'loading', error: undefined });
    try {
      const place = await api.communityPois.resolveLink(row.input);
      update(row.key, {
        status: 'ok', place, name: place.name ?? '',
        include: !!place.name && !isLikelyDuplicate(place),
      });
    } catch (err) {
      update(row.key, { status: 'error', error: err instanceof Error ? err.message : 'שגיאה', include: false });
    }
  };

  const readList = async () => {
    const entries = splitEntries(text);
    if (!entries.length) return;
    setError('');
    setSummary(null);
    if (entries.length > MAX_ENTRIES) setError(`נקראו רק ${MAX_ENTRIES} הראשונים מתוך ${entries.length}. את השאר הוסיפו בסבב נוסף.`);
    const fresh: Row[] = entries.slice(0, MAX_ENTRIES).map(input => ({
      key: nextKey.current++, input, status: 'waiting', name: '', category: allCategory, difficulty: allDifficulty, include: false,
    }));
    setRows(fresh);
    setReading(true);
    const queue = [...fresh];
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) await resolveRow(row);
    }));
    setReading(false);
    // A place that repeats an earlier line is left out.
    setRows(prev => {
      const repeats = repeatsInList(prev.map(r => r.place ?? null));
      return prev.map((r, i) => (repeats[i] >= 0 ? { ...r, include: false } : r));
    });
  };

  const applyToAll = () =>
    setRows(prev => prev.map(r => (r.createdId ? r : { ...r, category: allCategory, difficulty: allDifficulty })));

  const repeats = repeatsInList(rows.map(r => r.place ?? null));
  const chosen = rows.filter(r => r.include && r.status === 'ok' && r.place && r.name.trim() && !r.createdId);

  const addPlaces = async () => {
    if (!chosen.length || saving) return;
    setSaving(true);
    setError('');
    try {
      const result: BulkCreateResult = await api.locations.bulkCreate(chosen.map(r => ({
        name: r.name.trim(),
        latitude: r.place!.latitude,
        longitude: r.place!.longitude,
        category: r.category,
        difficulty: r.difficulty || null,
        googlePlaceId: r.place!.googlePlaceId,
        coordsVerified: r.place!.exact,
      })));
      setRows(prev => prev.map(r => {
        const i = chosen.findIndex(c => c.key === r.key);
        if (i < 0) return r;
        const made = result.created.find(c => c.index === i);
        const skipped = result.skipped.find(s => s.index === i);
        return {
          ...r, include: false,
          createdId: made?.id,
          skippedFor: skipped ? { id: skipped.existingId, name: skipped.existingName } : undefined,
        };
      }));
      setSummary({ created: result.created.length, skipped: result.skipped.length });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ההוספה נכשלה');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || !isAdmin) return null;

  return (
    <div style={{ background: '#f8fafc', minHeight: '100vh', direction: 'rtl', fontFamily: font }}>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px 160px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: '#1a2e2a', margin: 0 }}>ייבוא מקומות מקישורים</h1>
          <button type="button" onClick={() => navigate('/Admin/places')} style={{ border: 'none', background: 'none', color: '#0d9e6e', fontWeight: 700, cursor: 'pointer', fontFamily: font }}>
            ← ניהול מקומות
          </button>
        </div>

        <section style={card} aria-labelledby="import-step1">
          <h2 id="import-step1" style={{ fontSize: 15, fontWeight: 800, margin: '0 0 6px' }}>1. הדביקו קישורים מגוגל מפות</h2>
          <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 10px' }}>
            קישור בכל שורה, או טקסט שיתוף מהאפליקציה. בלי קישורים, כל שורה נחשבת לשם מקום. עד {MAX_ENTRIES} בכל סבב.
          </p>
          <textarea aria-label="רשימת קישורים" value={text} onChange={e => setText(e.target.value)} rows={7} dir="ltr"
            placeholder={'https://maps.app.goo.gl/...\nhttps://maps.app.goo.gl/...'}
            style={{ width: '100%', boxSizing: 'border-box', border: '2px solid #e2e8f0', borderRadius: 12, padding: 12, fontSize: 13, fontFamily: 'monospace', resize: 'vertical' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={readList} disabled={reading || !text.trim()} style={primary(!reading && !!text.trim())}>
              {reading ? `קורא... (${rows.filter(r => r.status === 'ok' || r.status === 'error').length}/${rows.length})` : 'קריאת הקישורים'}
            </button>
          </div>
        </section>

        {rows.length > 0 && (
          <section style={card} aria-labelledby="import-step2">
            <h2 id="import-step2" style={{ fontSize: 15, fontWeight: 800, margin: '0 0 10px' }}>2. בדקו את הרשימה</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12, background: '#f8fafc', borderRadius: 12, padding: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>לכולם:</span>
              <select aria-label="קטגוריה לכולם" value={allCategory} onChange={e => setAllCategory(e.target.value)} style={selectStyle}>
                {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <select aria-label="רמת קושי לכולם" value={allDifficulty} onChange={e => setAllDifficulty(e.target.value)} style={selectStyle}>
                <option value="">קושי לא צוין</option>
                {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              <button type="button" onClick={applyToAll} style={{ ...selectStyle, cursor: 'pointer', fontWeight: 700, color: '#0d9e6e' }}>החלה על כל השורות</button>
            </div>

            <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {rows.map((r, i) => (
                <ImportRow key={r.key} row={r} line={i + 1} repeatOf={repeats[i] >= 0 ? repeats[i] + 1 : null}
                  onChange={patch => update(r.key, patch)} onRetry={() => resolveRow(r)} />
              ))}
            </ol>
          </section>
        )}

        {summary && (
          <div role="status" style={{ ...card, background: '#f0fdf8', border: '1px solid #bbf7d0', fontSize: 14, fontWeight: 700, color: '#065f46' }}>
            נוספו {summary.created} מקומות למפה{summary.skipped ? `, ${summary.skipped} דולגו כי כבר קיימים` : ''}.
            {' '}<span style={{ fontWeight: 400, color: '#374151' }}>תמונות ותיאור מוסיפים בעריכת המקום.</span>
          </div>
        )}
        {error && <div role="alert" style={{ ...card, background: '#fef2f2', color: '#dc2626', fontSize: 13 }}>{error}</div>}
      </div>

      {rows.length > 0 && (
        <div style={{ position: 'fixed', bottom: 'calc(var(--nav-h) + var(--safe-bottom))', left: 0, right: 'var(--rail-w, 0px)', zIndex: 1999, background: '#fff', borderTop: '1px solid #e2e8f0', padding: '12px 16px', boxShadow: '0 -4px 16px rgba(0,0,0,0.06)' }}>
          <div style={{ maxWidth: 900, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 13, color: '#64748b' }}>נבחרו {chosen.length} מתוך {rows.length}</span>
            <button type="button" onClick={addPlaces} disabled={!chosen.length || saving || reading} style={{ ...primary(!!chosen.length && !saving && !reading), marginRight: 'auto' }}>
              {saving ? 'מוסיף...' : `הוספת ${chosen.length} מקומות למפה`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ImportRow({ row, line, repeatOf, onChange, onRetry }: Readonly<{
  row: Row; line: number; repeatOf: number | null; onChange: (patch: Partial<Row>) => void; onRetry: () => void;
}>) {
  const p = row.place;
  const likely = p?.existing.filter(e => e.level !== 'nearby') ?? [];
  const done = !!row.createdId || !!row.skippedFor;
  const canInclude = row.status === 'ok' && !done;

  return (
    <li style={{ borderTop: '1px solid #f1f5f9', padding: '10px 0', display: 'flex', gap: 10, alignItems: 'flex-start', opacity: done && !row.createdId ? 0.6 : 1 }}>
      <input type="checkbox" aria-label={`לכלול את שורה ${line}`} checked={row.include} disabled={!canInclude}
        onChange={e => onChange({ include: e.target.checked })} style={{ marginTop: 9, width: 18, height: 18 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 11, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'ltr', textAlign: 'right' }}>
          {line}. {row.input}
        </div>

        {(row.status === 'waiting' || row.status === 'loading') && <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>{row.status === 'loading' ? 'קורא...' : 'ממתין'}</div>}

        {row.status === 'error' && (
          <div style={{ fontSize: 13, color: '#dc2626', marginTop: 4 }}>
            {row.error} <button type="button" onClick={onRetry} style={{ border: 'none', background: 'none', color: '#0d9e6e', fontWeight: 700, cursor: 'pointer', fontFamily: font }}>ניסיון חוזר</button>
          </div>
        )}

        {row.status === 'ok' && p && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              <input aria-label={`שם המקום בשורה ${line}`} value={row.name} disabled={done} onChange={e => onChange({ name: e.target.value })}
                placeholder="שם המקום" maxLength={255}
                style={{ flex: '1 1 180px', border: `1.5px solid ${row.name.trim() ? '#e2e8f0' : '#fca5a5'}`, borderRadius: 10, padding: '7px 10px', fontSize: 14, fontFamily: font }} />
              <select aria-label={`קטגוריה בשורה ${line}`} value={row.category} disabled={done} onChange={e => onChange({ category: e.target.value })} style={selectStyle}>
                {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <select aria-label={`רמת קושי בשורה ${line}`} value={row.difficulty} disabled={done} onChange={e => onChange({ difficulty: e.target.value })} style={selectStyle}>
                <option value="">קושי לא צוין</option>
                {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`} target="_blank" rel="noreferrer" style={{ color: '#64748b' }}>
                {p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}
              </a>
              {p.address && <span>{p.address}</span>}
              {!p.exact && <span style={{ color: '#b45309', fontWeight: 700 }}>מיקום לפי מרכז המפה בלבד: בדקו אחרי ההוספה</span>}
              {!row.name.trim() && <span style={{ color: '#dc2626', fontWeight: 700 }}>חסר שם</span>}
            </div>
            {repeatOf && !done && <div style={{ fontSize: 12, color: '#b45309', fontWeight: 700, marginTop: 4 }}>אותו מקום כמו שורה {repeatOf}</div>}
            {likely.length > 0 && !done && (
              <div style={{ fontSize: 12, color: '#92400e', marginTop: 4 }}>
                <strong>ייתכן שכבר קיים: </strong>
                {likely.map((e, i) => (
                  <span key={`${e.kind}${e.id}`}>
                    {i > 0 && ', '}
                    {e.kind === 'place'
                      ? <a href={`/POIDetail?id=${e.id}`} target="_blank" rel="noreferrer" style={{ color: '#0d9e6e', fontWeight: 700 }}>{e.name}</a>
                      : <span>{e.name} (ממתין לאישור)</span>}
                    {' '}({e.distanceM < 1000 ? `${e.distanceM} מ'` : `${(e.distanceM / 1000).toFixed(1)} ק"מ`})
                  </span>
                ))}
              </div>
            )}
            {row.createdId && (
              <div style={{ fontSize: 12, color: '#065f46', fontWeight: 700, marginTop: 4 }}>
                נוסף למפה · <a href={`/POIDetail?id=${row.createdId}`} target="_blank" rel="noreferrer" style={{ color: '#0d9e6e' }}>לדף המקום</a>
              </div>
            )}
            {row.skippedFor && (
              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700, marginTop: 4 }}>
                דולג: כבר קיים כ<a href={`/POIDetail?id=${row.skippedFor.id}`} target="_blank" rel="noreferrer" style={{ color: '#0d9e6e' }}>{row.skippedFor.name}</a>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}
