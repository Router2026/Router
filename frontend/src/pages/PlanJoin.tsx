// src/pages/PlanJoin.tsx — where a group plan's WhatsApp link lands (/join/:token).
// Shows what the plan is without signing in. Join with your account, or as a guest with just a
// name (the guest token is kept on this device).

import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, getPlanGuestToken, type PlanInvitePreview } from '../api';
import { useAuth } from '../context/AuthContext';
import { C, formatDay, input, kindMeta } from '../components/plans/ui';
import Glyph from '../components/Glyph';
import LoadError from '../components/LoadError';
import { isMissing } from '../utils/loadError';

const big: React.CSSProperties = { width: '100%', minHeight: 50, border: 'none', borderRadius: 16, fontSize: 16, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' };

export default function PlanJoin() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isGuest, isLoading } = useAuth();
  const signedIn = !!user && !isGuest;
  const [preview, setPreview] = useState<PlanInvitePreview | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'invalid' | 'failed' | 'joining'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.plans.previewInvite(token)
      .then(p => {
        // Already in as a guest on this device: straight to the plan.
        if (!signedIn && getPlanGuestToken(p.plan_id)) { navigate(`/plans/${p.plan_id}`, { replace: true }); return; }
        setPreview(p); setStatus('ready');
      })
      .catch(err => setStatus(isMissing(err) ? 'invalid' : 'failed'));
  }, [token, signedIn, navigate, reloadKey]);

  const join = async (asGuest: boolean) => {
    setError(null);
    setStatus('joining');
    try {
      const planId = await api.plans.join(token, asGuest ? name.trim() : undefined);
      navigate(`/plans/${planId}`, { replace: true });
    } catch (err) {
      setStatus('ready');
      const code = err instanceof ApiError ? err.code : undefined;
      if (code === 'NOT_FOUND') setStatus('invalid');
      else setError(code === 'LIMIT_REACHED' ? 'התוכנית מלאה, או שהצטרפו הרבה אורחים בשעה האחרונה. נסו שוב מאוחר יותר.' : 'לא הצלחנו לצרף אתכם. נסו שוב.');
    }
  };

  const meta = preview ? kindMeta(preview.kind) : null;

  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(160deg, #7c3aed 0%, #0d9e6e 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, direction: 'rtl', fontFamily: 'Heebo, sans-serif' }}>
      <div style={{ background: '#fff', borderRadius: 16, padding: '28px 22px', width: '100%', maxWidth: 420, textAlign: 'center', boxShadow: '0 12px 40px rgba(0,0,0,0.15)' }}>
        {status === 'loading' || isLoading ? (
          <div style={{ color: C.faint }}>טוען...</div>
        ) : status === 'failed' ? (
          <LoadError message="ההזמנה לא נטענה" onRetry={() => { setStatus('loading'); setReloadKey(k => k + 1); }} />
        ) : status === 'invalid' || !preview || !meta ? (
          <>
            <div style={{ fontSize: 40 }}><Glyph e="🔗" /></div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: C.ink, margin: '8px 0' }}>הקישור כבר לא פעיל</h1>
            <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>ייתכן שהמארגנים יצרו קישור חדש או כיבו אותו. בקשו מהם קישור עדכני.</p>
            <button type="button" onClick={() => navigate('/')} style={{ ...big, background: '#f1f5f9', color: '#334155', marginTop: 12 }}>לדף הבית</button>
          </>
        ) : (
          <>
            <div style={{ fontSize: 44 }} aria-hidden="true"><Glyph e={meta.emoji} /></div>
            <div style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>{preview.owner_name} מזמין/ה אתכם לתכנן ביחד</div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: C.ink, margin: '6px 0 4px' }}>{preview.title}</h1>
            <div style={{ fontSize: 13, color: C.faint, marginBottom: 16 }}>
              {[meta.label, preview.chosen_date ? formatDay(preview.chosen_date, true) : null, `${preview.members} משתתפים`, `${preview.places} מקומות ברשימה`].filter(Boolean).join(' · ')}
            </div>
            <p style={{ fontSize: 14, color: '#334155', lineHeight: 1.6, marginBottom: 18 }}>
              מוסיפים מקומות לרשימה המשותפת, עושים לייק, מסמנים מתי מתאים ואומרים מה מביאים.
            </p>

            {signedIn ? (
              <button type="button" onClick={() => join(false)} disabled={status === 'joining'} style={{ ...big, background: C.accent, color: '#fff' }}>
                {status === 'joining' ? 'מצטרפים…' : 'הצטרפות לתוכנית'}
              </button>
            ) : (
              <>
                <label htmlFor="guest-name" style={{ display: 'block', textAlign: 'right', fontSize: 13, fontWeight: 800, color: '#334155', marginBottom: 6 }}>איך לקרוא לכם?</label>
                <input id="guest-name" value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="השם שלכם" autoComplete="given-name"
                  onKeyDown={e => { if (e.key === 'Enter' && name.trim().length >= 2) void join(true); }}
                  style={{ ...input, minHeight: 48, fontSize: 16, marginBottom: 10 }} />
                <button type="button" onClick={() => join(true)} disabled={status === 'joining' || name.trim().length < 2}
                  style={{ ...big, background: C.accent, color: '#fff', opacity: name.trim().length < 2 ? 0.6 : 1 }}>
                  {status === 'joining' ? 'מצטרפים…' : 'הצטרפות בלי חשבון'}
                </button>
                <button type="button" onClick={() => navigate('/Login', { state: { from: location } })}
                  style={{ ...big, background: '#f1f5f9', color: '#334155', marginTop: 8, minHeight: 44, fontSize: 14 }}>
                  יש לי חשבון, התחברות
                </button>
              </>
            )}
            {error && <div role="alert" style={{ color: C.red, fontSize: 13, marginTop: 10 }}>{error}</div>}
          </>
        )}
      </div>
    </div>
  );
}
