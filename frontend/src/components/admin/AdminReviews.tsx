// Community content waiting for a decision. Approving a route or a photo is what gives credits for it.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../api';
import LoadError from '../LoadError';
import { C } from '../community/routeFacts';

const card: React.CSSProperties = { background: '#fff', borderRadius: 16, padding: 18, marginBottom: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' };
const btn = (primary: boolean): React.CSSProperties => ({ minHeight: 44, padding: '0 18px', borderRadius: 10, border: `1.5px solid ${primary ? '#047857' : '#fca5a5'}`, background: primary ? '#047857' : '#fff', color: primary ? '#fff' : '#b91c1c', fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' });
const muted: React.CSSProperties = { fontSize: 13, color: C.muted };
const fail = (err: unknown) => toast.error(err instanceof Error ? err.message : 'הפעולה לא הצליחה');
const STATUS = { pending: 'ממתין', approved: 'אושר', rejected: 'נדחה' } as const;

export function AdminRouteReviews() {
  const qc = useQueryClient();
  const [list, setList] = useState<'pending' | 'reviewed'>('pending');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const { data, isLoading, isError, isFetching, refetch } = useQuery({ queryKey: ['admin', 'route-reviews', list], queryFn: () => api.admin.routeReviews(list), staleTime: 0 });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'approve' | 'reject' }) => api.admin.reviewRoute(id, action, notes[id]?.trim() || undefined),
    onSuccess: (_d, v) => { toast.success(v.action === 'approve' ? 'המסלול אושר' : 'המסלול ירד מהקהילה'); qc.invalidateQueries({ queryKey: ['admin'] }); qc.invalidateQueries({ queryKey: ['publicTrips'] }); }, onError: fail,
  });
  return (
    <>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {(['pending', 'reviewed'] as const).map(k => <button key={k} type="button" aria-pressed={list === k} onClick={() => setList(k)} style={{ ...btn(list === k), borderColor: list === k ? '#047857' : C.line, color: list === k ? '#fff' : '#475569' }}>{k === 'pending' ? 'ממתינים' : 'טופלו'}</button>)}
      </div>
      {isLoading && <p style={{ ...muted, textAlign: 'center', padding: 24 }}>טוען…</p>}
      {isError && <LoadError message="המסלולים לא נטענו" busy={isFetching} onRetry={() => { void refetch(); }} />}
      {data?.length === 0 && <p style={{ ...card, ...muted, textAlign: 'center' }}>{list === 'pending' ? 'אין מסלולים שמחכים לאישור' : 'עוד לא טופלו מסלולים'}</p>}
      {data?.map(r => (
        <article key={r.id} style={card}>
          <Link to={`/trips/${r.id}`} style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{r.name}</Link>
          <div style={muted}>{r.creator_name} · {new Date(r.created_at).toLocaleDateString('he-IL')}{r.review_status ? ` · ${STATUS[r.review_status]}` : ''}</div>
          {r.description && <p style={{ margin: '8px 0', fontSize: 14, lineHeight: 1.6, color: C.text }}>{r.description}</p>}
          <div style={muted}>{r.stops.join(' ← ')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {r.review_status !== 'approved' && <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: r.id, action: 'approve' })} style={btn(true)}>אישור</button>}
            {r.review_status !== 'rejected' && (
              <>
                <input value={notes[r.id] ?? ''} onChange={e => setNotes(n => ({ ...n, [r.id]: e.target.value }))} maxLength={150} aria-label={`סיבת הדחייה של ${r.name}`} placeholder="סיבה (תישלח ליוצר)" style={{ flex: 1, minWidth: 160, minHeight: 44, boxSizing: 'border-box', padding: '0 12px', borderRadius: 10, border: `1.5px solid ${C.line}`, fontSize: 16, fontFamily: 'Heebo, sans-serif' }} />
                <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: r.id, action: 'reject' })} style={btn(false)}>דחייה</button>
              </>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

export function AdminPhotoReviews() {
  const qc = useQueryClient();
  const { data, isLoading, isError, isFetching, refetch } = useQuery({ queryKey: ['admin', 'photo-reviews'], queryFn: api.admin.photoReviews, staleTime: 0 });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'approve' | 'reject' }) => api.admin.reviewPhoto(id, action),
    onSuccess: (_d, v) => { toast.success(v.action === 'approve' ? 'התמונה אושרה' : 'התמונה נדחתה'); qc.invalidateQueries({ queryKey: ['admin'] }); }, onError: fail,
  });
  if (isLoading) return <p style={{ ...muted, textAlign: 'center', padding: 24 }}>טוען…</p>;
  if (isError) return <LoadError message="התמונות לא נטענו" busy={isFetching} onRetry={() => { void refetch(); }} />;
  if (!data?.length) return <p style={{ ...card, ...muted, textAlign: 'center' }}>אין תמונות שמחכות לאישור</p>;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
      {data.map(p => (
        <article key={p.id} style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 0 }}>
          <img src={p.media_url} alt={p.caption ?? `תמונה של ${p.location_name}`} loading="lazy" style={{ width: '100%', height: 170, objectFit: 'cover', display: 'block' }} />
          <div style={{ padding: 14 }}>
            <Link to={`/POIDetail?id=${p.location_id}`} style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>{p.location_name}</Link>
            <div style={muted}>{p.uploader_name} · {p.filled_gap ? 'למקום לא הייתה תמונה' : 'למקום כבר יש תמונה, לא מזכה'}</div>
            {p.caption && <p style={{ margin: '6px 0 0', fontSize: 13, color: C.text }}>{p.caption}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: p.id, action: 'approve' })} style={btn(true)}>אישור</button>
              <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: p.id, action: 'reject' })} style={btn(false)}>דחייה</button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
