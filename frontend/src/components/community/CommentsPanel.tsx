// The comments of a route, in a sheet over the page.

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api, type RouteComment } from '../../api';
import { nameOf } from '../../utils/publicName';
import RouterBadge from './RouterBadge';

interface Viewer { isGuest?: boolean; avatar_url?: string | null; username?: string | null }

export default function CommentsPanel({ tripId, isOpen, onClose, currentUser, onCountChange }: {
  tripId: number; isOpen: boolean; onClose: () => void; currentUser: Viewer | null; onCountChange?: (n: number) => void;
}) {
  const [comments, setComments] = useState<RouteComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    api.publicTrips.getComments(tripId)
      .then(cs => { setComments(cs); onCountChange?.(cs.length); })
      .catch(() => { })
      .finally(() => setLoading(false));
    setTimeout(() => inputRef.current?.focus(), 300);
  }, [isOpen, tripId, onCountChange]);

  useEffect(() => {
    if (isOpen) setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  }, [comments.length, isOpen]);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const c = await api.publicTrips.addComment(tripId, text.trim());
      const updated = [...comments, c];
      setComments(updated);
      onCountChange?.(updated.length);
      setText('');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'התגובה לא נשלחה'); } finally { setSending(false); }
  };

  if (!isOpen) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'flex-end', direction: 'rtl' }}>
      <button type="button" aria-label="סגור" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', border: 'none', cursor: 'default', padding: 0 }} />
      <div style={{ background: '#fff', borderRadius: '24px 24px 0 0', width: '100%', maxWidth: 640, margin: '0 auto', maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxShadow: '0 -12px 48px rgba(0,0,0,0.22)', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10, paddingBottom: 4 }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: '#e2e8f0' }} />
        </div>
        <div style={{ padding: '8px 20px 14px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: '#111' }}>
            תגובות {comments.length > 0 && <span style={{ color: '#64748b', fontWeight: 500, fontSize: 14 }}>({comments.length})</span>}
          </div>
          <button type="button" aria-label="סגירה" onClick={onClose} style={{ border: 'none', background: '#f1f5f9', borderRadius: '50%', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 18, fontWeight: 600 }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
          {loading && (
            <div style={{ textAlign: 'center', color: '#64748b', padding: 32 }}>
              <div>טוען תגובות...</div>
            </div>
          )}
          {!loading && !comments.length && (
            <div style={{ textAlign: 'center', padding: '40px 20px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><MessageCircle size={40} color="#94a3b8" strokeWidth={1.6} aria-hidden="true" /></div>
              <div style={{ fontWeight: 700, color: '#374151', marginBottom: 4 }}>אין תגובות עדיין</div>
              <div style={{ fontSize: 13, color: '#64748b' }}>היו הראשונים להגיב!</div>
            </div>
          )}
          {comments.map(c => (
            <div key={c.id} style={{ display: 'flex', gap: 10, marginBottom: 16, alignItems: 'flex-start' }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'linear-gradient(135deg,#0d9e6e,#34d399)', flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: '#fff', fontWeight: 800 }}>
                {c.avatar_url ? <img src={c.avatar_url} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : nameOf(c).charAt(0).toUpperCase()}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ background: '#f8fafc', borderRadius: '4px 16px 16px 16px', padding: '10px 14px' }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: '#0d9e6e', marginBottom: 3 }}>{nameOf(c)}<RouterBadge badge={c.author_badge} size={10} /></div>
                  <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.55 }}>{c.content}</div>
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 4, paddingRight: 4 }}>{new Date(c.created_at).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        {currentUser && !currentUser.isGuest ? (
          <div style={{ padding: '12px 16px 20px', borderTop: '1px solid #f1f5f9', display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg,#0d9e6e,#34d399)', flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#fff', fontWeight: 800 }}>
              {currentUser.avatar_url ? <img src={currentUser.avatar_url} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : (currentUser.username || 'U').charAt(0).toUpperCase()}
            </div>
            <input
              ref={inputRef}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              placeholder="הוספת תגובה..." aria-label="תגובה" maxLength={1000}
              style={{ flex: 1, padding: '10px 16px', borderRadius: 16, border: '1.5px solid #e2e8f0', fontSize: 14, fontFamily: 'Heebo, sans-serif', outline: 'none', background: '#f8fafc', transition: 'border-color 0.2s' }}
              onFocus={e => e.currentTarget.style.borderColor = '#0d9e6e'}
              onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'}
            />
            <button type="button" aria-label="שליחת התגובה" onClick={send} disabled={!text.trim() || sending}
              style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: text.trim() ? 'linear-gradient(135deg,#0d9e6e,#059669)' : '#e2e8f0', color: '#fff', cursor: text.trim() ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.2s' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={text.trim() ? '#fff' : '#94a3b8'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </div>
        ) : (
          <div style={{ padding: '16px 20px 24px', textAlign: 'center', color: '#64748b', fontSize: 13 }}>
            <Link to="/Login" style={{ color: '#0d9e6e', fontWeight: 700, textDecoration: 'none' }}>התחברו</Link> כדי להגיב
          </div>
        )}
      </div>
    </div>
  );
}
