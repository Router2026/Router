// Adding places to a plan's shared list, three ways:
//   🧭 browse: pick a region (the plan's by default) and optionally a kind of place, and scroll
//      the best rated with photos. For people who don't know place names.
//   🔎 search: by name, or add a free-text idea ("ice cream on the way home").
//   🧺 mine: import from my trip bucket and favorites, several at once.

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, type PlanState, type POI, type Region } from '../../api';
import { useTripBucket } from '../../context/TripBucketContext';
import { useFavorites } from '../../context/FavoritesContext';
import { C, btn, card, chip, input, label, primaryBtn, showError } from './ui';
import type { Act } from './types';
import Glyph from '../Glyph';
import { ratingFromRow, ratingText } from '../../utils/ratings';

type Mode = 'browse' | 'search' | 'mine';
const PAGE = 12;

/** A place the user can add, from any of the three sources. */
interface Option { id: number; name: string; region?: string | null; category?: string | null; image?: string | null; rating?: string | null }

const fromPoi = (p: POI): Option => ({
  id: Number(p.id), name: p.name, region: p.region, category: p.category, image: p.thumbnail || p.main_image || p.images?.[0] || null,
  rating: ratingText(p),
});

export default function AddPlaces({ state, act, busy }: Readonly<{ state: PlanState; act: Act; busy: string | null }>) {
  const { plan } = state;
  const [mode, setMode] = useState<Mode>('browse');
  const onList = useMemo(() => new Set(state.places.map(p => p.location_id).filter(Boolean) as number[]), [state.places]);

  const addOne = (o: Option, note?: string, done?: () => void) =>
    act(`add${o.id}`, () => api.plans.addPlace(plan.id, { location_id: o.id, note: note?.trim() || undefined }), { done, success: `${o.name} נוסף לרשימה` });

  return (
    <section style={card} aria-labelledby="add-place-title">
      <h3 id="add-place-title" style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 800, color: C.ink }}>להוסיף מקומות לרשימה</h3>
      <div role="tablist" aria-label="איך להוסיף" style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        {([['browse', 'לפי אזור'], ['search', 'חיפוש או רעיון'], ['mine', 'מהסל והמועדפים']] as const).map(([m, text]) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} style={chip(mode === m)} onClick={() => setMode(m)}>{text}</button>
        ))}
      </div>
      {mode === 'browse' && <Browse planRegion={plan.region} onList={onList} busy={busy} onAdd={o => addOne(o)} />}
      {mode === 'search' && <Search planId={plan.id} onList={onList} busy={busy} act={act} onAdd={addOne} />}
      {mode === 'mine' && <Mine planId={plan.id} onList={onList} busy={busy} act={act} />}
    </section>
  );
}

// ── Browse by region and kind ───────────────────────────────────────────────

/**
 * Friendly kinds of places. The DB's categories overlap (מים / מעיין / נחל), so each kind asks
 * for several at once (the locations API takes a comma-separated list).
 */
const KINDS_OF_PLACE = [
  { key: 'water', label: 'מים ומעיינות', cats: ['מים', 'מעיין', 'נחל'] },
  { key: 'nature', label: 'טבע ושמורות', cats: ['טבע', 'שמורת טבע', 'יער'] },
  { key: 'trails', label: 'מסלולי הליכה', cats: ['מסלול', 'נחל'] },
  { key: 'views', label: 'נוף ותצפיות', cats: ['נוף', 'מצפה'] },
  { key: 'history', label: 'היסטוריה', cats: ['היסטוריה', 'אתר היסטורי'] },
  { key: 'beach', label: 'חופים', cats: ['חוף'] },
  { key: 'geology', label: 'גיאולוגיה', cats: ['גיאולוגיה'] },
  { key: 'food', label: 'אוכל', cats: ['אוכל'] },
] as const;

let regionsCache: Region[] | null = null;
async function loadRegions(): Promise<Region[]> {
  regionsCache ??= await api.regions.list().catch(() => [] as Region[]);
  return regionsCache;
}

function Browse({ planRegion, onList, busy, onAdd }: Readonly<{ planRegion: string | null; onList: Set<number>; busy: string | null; onAdd: (o: Option) => void }>) {
  const [regions, setRegions] = useState<Region[]>(regionsCache ?? []);
  const [region, setRegion] = useState<string>(planRegion ?? '');
  const [kind, setKind] = useState<string>('');
  const [items, setItems] = useState<Option[]>([]);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const seq = useRef(0);

  useEffect(() => { loadRegions().then(setRegions).catch(() => {}); }, []);
  useEffect(() => { if (planRegion && !region) setRegion(planRegion); }, [planRegion, region]);

  const fetchPage = (offset: number) => {
    const mySeq = ++seq.current;
    setLoading(true);
    const cats = KINDS_OF_PLACE.find(k => k.key === kind)?.cats.join(',');
    api.locations.list({ region: region || undefined, category: cats, complete: true, limit: PAGE, offset })
      .then(r => {
        if (mySeq !== seq.current) return;
        const page = r.map(fromPoi);
        setItems(prev => (offset ? [...prev, ...page] : page));
        setMore(r.length === PAGE);
      })
      .catch(() => { if (mySeq === seq.current) setMore(false); })
      .finally(() => { if (mySeq === seq.current) setLoading(false); });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchPage(0); }, [region, kind]);

  return (
    <>
      <span style={label}>אזור</span>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
        <button type="button" style={chip(region === '')} onClick={() => setRegion('')}>כל הארץ</button>
        {regions.map(r => (
          <button key={r.id} type="button" aria-pressed={region === r.name} style={{ ...chip(region === r.name), flexShrink: 0 }} onClick={() => setRegion(r.name)}>{r.name}</button>
        ))}
      </div>
      <span style={{ ...label, marginTop: 10 }}>מה בא לכם?</span>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
        <button type="button" style={{ ...chip(kind === '', C.purple), flexShrink: 0 }} onClick={() => setKind('')}>הכל</button>
        {KINDS_OF_PLACE.map(k => (
          <button key={k.key} type="button" aria-pressed={kind === k.key} style={{ ...chip(kind === k.key, C.purple), flexShrink: 0 }}
            onClick={() => setKind(kind === k.key ? '' : k.key)}>{k.label}</button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, marginTop: 12 }}>
        {items.map(o => <PlaceTile key={o.id} o={o} taken={onList.has(o.id)} busy={busy === `add${o.id}`} onAdd={() => onAdd(o)} />)}
      </div>
      {!loading && items.length === 0 && <div style={{ fontSize: 13, color: C.faint, marginTop: 10 }}>לא מצאנו כאן מקומות כאלה עם תמונה ותיאור. נסו סוג או אזור אחר, או חפשו לפי שם.</div>}
      {loading && <div style={{ fontSize: 13, color: C.faint, marginTop: 10 }}>טוען…</div>}
      {more && !loading && (
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <button type="button" style={btn} onClick={() => fetchPage(items.length)}>עוד מקומות</button>
        </div>
      )}
    </>
  );
}

function PlaceTile({ o, taken, busy, onAdd }: Readonly<{ o: Option; taken: boolean; busy: boolean; onAdd: () => void }>) {
  const [photoFailed, setPhotoFailed] = useState(false);
  return (
    <div style={{ border: `1.5px solid ${taken ? C.accent : C.line}`, borderRadius: 14, overflow: 'hidden', background: '#fff', display: 'flex', flexDirection: 'column' }}>
      <a href={`/POIDetail?id=${o.id}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', color: 'inherit' }} title="פרטים על המקום">
        {o.image && !photoFailed
          ? <img src={o.image} alt="" loading="lazy" onError={() => setPhotoFailed(true)} style={{ width: '100%', height: 92, objectFit: 'cover', display: 'block' }} />
          : <div aria-hidden="true" style={{ height: 92, background: C.soft, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26 }}><Glyph e="📍" /></div>}
        <div style={{ padding: '7px 9px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: C.ink, lineHeight: 1.3 }}>{o.name}</div>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
            {[o.category, o.region, o.rating].filter(Boolean).join(' · ')}
          </div>
        </div>
      </a>
      <div style={{ padding: 8, marginTop: 'auto' }}>
        <button type="button" disabled={taken || busy} onClick={onAdd}
          style={{ ...btn, width: '100%', minHeight: 32, ...(taken ? { color: C.accent, borderColor: C.accent } : { background: C.accent, borderColor: C.accent, color: '#fff' }) }}>
          {taken ? '✓ ברשימה' : busy ? '…' : '+ להוספה'}
        </button>
      </div>
    </div>
  );
}

// ── Search by name, or a free-text idea ─────────────────────────────────────

function Search({ planId, onList, busy, act, onAdd }: Readonly<{
  planId: number; onList: Set<number>; busy: string | null; act: Act;
  onAdd: (o: Option, note?: string, done?: () => void) => void;
}>) {
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [results, setResults] = useState<Option[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const mySeq = ++seq.current;
    const t = setTimeout(() => {
      if (q.length < 2) { if (mySeq === seq.current) setResults([]); return; }
      api.locations.list({ search: q, limit: 6 })
        .then(r => { if (mySeq === seq.current) setResults(r.map(fromPoi)); })
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const clear = () => { setQuery(''); setNote(''); setResults([]); };

  return (
    <>
      <label htmlFor="place-search" style={label}>שם של מקום, או רעיון משלכם</label>
      <input id="place-search" type="search" value={query} onChange={e => setQuery(e.target.value)} maxLength={80}
        placeholder="למשל: עין גדי, או ״פיקניק על הדשא״" style={input} />
      {query.trim().length >= 2 && (
        <>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="הערה (לא חובה): למה כדאי?" maxLength={200}
            aria-label="הערה למקום" style={{ ...input, marginTop: 8, minHeight: 38, fontSize: 13 }} />
          <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>
            {results.map(r => {
              const taken = onList.has(r.id);
              return (
                <li key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: C.ink }}>{r.name}<span style={{ color: C.faint, fontWeight: 500, fontSize: 12 }}> · {[r.category, r.region].filter(Boolean).join(' · ')}</span></span>
                  <button type="button" disabled={taken || busy === `add${r.id}`} onClick={() => onAdd(r, note, clear)}
                    style={{ ...btn, color: C.accent, borderColor: C.accent }}>{taken ? 'ברשימה' : '+ הוספה'}</button>
                </li>
              );
            })}
            <li style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0' }}>
              <span style={{ flex: 1, fontSize: 13, color: C.muted }}>להוסיף בתור רעיון: “{query.trim()}”</span>
              <button type="button" disabled={busy === 'idea'} style={btn}
                onClick={() => act('idea', () => api.plans.addPlace(planId, { custom_name: query.trim(), note: note.trim() || undefined }), { done: clear, success: 'הרעיון נוסף' })}>+ רעיון</button>
            </li>
          </ul>
          <div style={{ fontSize: 12, color: C.faint, marginTop: 4 }}>רעיון חופשי מופיע ברשימה ואפשר לעשות לו לייק, אבל הוא לא נכנס כעצירה במסלול.</div>
        </>
      )}
    </>
  );
}

// ── Import from my trip bucket and favorites ────────────────────────────────

function Mine({ planId, onList, busy, act }: Readonly<{ planId: number; onList: Set<number>; busy: string | null; act: Act }>) {
  const { items: bucket } = useTripBucket();
  const { favorites, loading } = useFavorites();
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const sources = useMemo(() => {
    const fromBucket = bucket.map(b => fromPoi(b.poi));
    const inBucket = new Set(fromBucket.map(o => o.id));
    const fromFavs: Option[] = favorites
      .filter(f => !inBucket.has(f.location_id))
      .map(f => ({ id: f.location_id, name: f.name ?? 'מקום', region: f.region_name, category: f.category, image: f.main_image ?? null, rating: ratingText(ratingFromRow(f as unknown as Record<string, unknown>)) }));
    return { fromBucket, fromFavs };
  }, [bucket, favorites]);

  const addable = [...sources.fromBucket, ...sources.fromFavs].filter(o => !onList.has(o.id));
  const toggle = (id: number) => setPicked(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickedList = addable.filter(o => picked.has(o.id));

  const importPicked = () => act('import', async () => {
    let added = 0;
    for (const o of pickedList) {
      try {
        await api.plans.addPlace(planId, { location_id: o.id });
        added++;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ALREADY_ADDED') continue; // someone beat us to it
        if (added) showError(err);
        if (!added) throw err;
        break;
      }
    }
    if (added) toast.success(added === 1 ? 'מקום אחד נוסף לרשימה' : `${added} מקומות נוספו לרשימה`);
  }, { done: () => setPicked(new Set()) });

  const group = (title: string, list: Option[], empty: string) => (
    <div style={{ marginTop: 6 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: '#334155', margin: '6px 0' }}>{title}</div>
      {list.length === 0
        ? <div style={{ fontSize: 12, color: C.faint }}>{empty}</div>
        : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {list.map(o => {
              const taken = onList.has(o.id);
              return (
                <li key={o.id}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: '1px solid #f1f5f9', cursor: taken ? 'default' : 'pointer', opacity: taken ? 0.55 : 1 }}>
                    <input type="checkbox" checked={taken || picked.has(o.id)} disabled={taken} onChange={() => toggle(o.id)}
                      style={{ width: 20, height: 20, accentColor: C.accent, flexShrink: 0 }} />
                    {o.image
                      ? <img src={o.image} alt="" loading="lazy" style={{ width: 40, height: 40, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
                      : <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 10, background: C.soft, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Glyph e="📍" /></span>}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: C.ink }}>{o.name}</span>
                      <span style={{ display: 'block', fontSize: 11, color: C.muted }}>{taken ? 'כבר ברשימה' : [o.category, o.region].filter(Boolean).join(' · ')}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );

  return (
    <>
      {group('סל המסלול שלי', sources.fromBucket, 'הסל ריק. אפשר להוסיף לסל מקומות מהמפה ומדף הגילוי.')}
      {group('המועדפים שלי', sources.fromFavs, loading ? 'טוען…' : 'אין מועדפים (או שאתם לא מחוברים).')}
      {addable.length > 0 && (
        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" style={primaryBtn} disabled={!pickedList.length || busy === 'import'} onClick={importPicked}>
            {busy === 'import' ? 'מוסיפים…' : pickedList.length ? `הוספת ${pickedList.length} לרשימה` : 'סמנו מקומות להוספה'}
          </button>
          <button type="button" style={btn} onClick={() => setPicked(new Set(addable.map(o => o.id)))}>לסמן הכל</button>
        </div>
      )}
    </>
  );
}
