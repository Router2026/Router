import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../api';
import StarRating from './StarRating';

export default function RatingModal({ tripId, isOpen, onClose, currentRating, onRated }: {
  tripId: number; isOpen: boolean; onClose: () => void; currentRating: number;
  onRated: (avg: number, count: number, user: number) => void;
}) {
  const [selected, setSelected] = useState(currentRating);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { setSelected(currentRating); }, [currentRating]);

  if (!isOpen) return null;

  const submit = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const r = await api.publicTrips.setRating(tripId, selected);
      onRated(r.average_rating, r.ratings_count, selected);
      onClose();
    } catch (err) { toast.error(err instanceof Error ? err.message : 'הדירוג לא נשמר'); } finally { setSubmitting(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', direction: 'rtl', padding: 20 }}>
      <button type="button" aria-label="סגור" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)', border: 'none', cursor: 'default', padding: 0 }} />
      <div style={{ background: '#fff', borderRadius: 16, padding: '28px 32px', width: '100%', maxWidth: 340, textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,0.2)', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Star size={36} color="#f59e0b" fill="#fde68a" strokeWidth={1.6} aria-hidden="true" /></div>
        <div style={{ fontWeight: 800, fontSize: 18, color: '#111', marginBottom: 4 }}>דרגו את המסלול</div>
        <div style={{ fontSize: 13, color: '#64748b', marginBottom: 24 }}>כמה כוכבים מגיע למסלול הזה?</div>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24 }}>
          <StarRating value={selected} onChange={setSelected} size={36} />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: '12px', borderRadius: 14, border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}>ביטול</button>
          <button onClick={submit} disabled={!selected || submitting}
            style={{ flex: 1, padding: '12px', borderRadius: 14, border: 'none', background: selected ? 'linear-gradient(135deg,#f59e0b,#d97706)' : '#e2e8f0', color: selected ? '#fff' : '#94a3b8', fontWeight: 800, cursor: selected ? 'pointer' : 'default', fontFamily: 'Heebo, sans-serif', fontSize: 14, transition: 'all 0.2s' }}>
            {submitting ? 'שומר...' : 'שלח דירוג'}
          </button>
        </div>
      </div>
    </div>
  );
}
