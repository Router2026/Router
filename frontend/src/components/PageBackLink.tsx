import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

/**
 * "Back" for info pages. In RTL the back arrow points right.
 * Opened directly (no in-app history), it goes to the home page instead of leaving the site.
 */
export function PageBackLink({ light = false }: Readonly<{ light?: boolean }>) {
  const navigate = useNavigate();
  const goBack = () => {
    const idx = (globalThis.history?.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/');
  };
  return (
    <button
      type="button"
      onClick={goBack}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', borderRadius: 10,
        padding: '6px 14px', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14, fontWeight: 600,
        background: light ? 'rgba(255,255,255,0.2)' : '#e2e8f0', color: light ? '#fff' : '#1a2e2a',
      }}
    >
      <ArrowRight size={16} aria-hidden="true" /> חזרה
    </button>
  );
}
