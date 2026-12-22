import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import Glyph from '../components/Glyph';
import Spinner from '../components/Spinner';
import { isValidEmail, withTimeout } from '../utils/validation';

/** The reset request gets this long before we tell the user to try again. */
const REQUEST_TIMEOUT_MS = 15000;

function errorMessage(e: unknown): string {
  const err = e as { code?: string; message?: string; status?: number };
  if (err.code === 'VALIDATION_ERROR') return 'כתובת האימייל לא תקינה. לדוגמה: name@example.com';
  if (err.code === 'TIMEOUT') return 'השרת לא ענה בזמן. בדקו את החיבור ונסו שוב.';
  if (err.status === 429 || /rate|too many/i.test(err.message ?? '')) return 'נשלחו יותר מדי בקשות. נסו שוב בעוד כמה דקות.';
  if (/network|fetch/i.test(err.message ?? '')) return 'אין חיבור לאינטרנט. בדקו את הרשת ונסו שוב.';
  return 'השליחה נכשלה. נסו שוב בעוד רגע.';
}

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailOk = isValidEmail(email);
  const showFormatError = touched && email.trim() !== '' && !emailOk;

  const handleSubmit = async () => {
    setTouched(true);
    setError(null);
    if (!emailOk) return;
    setLoading(true);
    try {
      await withTimeout(api.auth.forgotPassword(email.trim().toLowerCase()), REQUEST_TIMEOUT_MS);
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  if (sent) return (
    <div role="status" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f0f4f3', gap: 16, direction: 'rtl', padding: 24 }}>
      <div style={{ fontSize: 64 }}><Glyph e="📬" /></div>
      <h1 style={{ fontSize: 22, fontWeight: 800, color: '#1a2e2a', margin: 0 }}>בדקו את תיבת הדואר</h1>
      <p style={{ fontSize: 15, color: '#475569', textAlign: 'center', maxWidth: 340, margin: 0, lineHeight: 1.7 }}>
        אם <bdi dir="ltr"><strong>{email.trim()}</strong></bdi> רשום אצלנו, שלחנו אליו קישור לאיפוס הסיסמה. הקישור תקף לשעה.
        לא הגיע תוך כמה דקות? כדאי לבדוק בתיקיית הספאם.
      </p>
      <button type="button" onClick={() => navigate('/Login')} style={{ marginTop: 8, padding: '12px 28px', background: '#0f172a', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
        חזרה להתחברות
      </button>
      <button type="button" onClick={() => { setSent(false); setTouched(false); }} style={{ background: 'none', border: 'none', color: '#0d9e6e', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}>
        שליחה לכתובת אחרת
      </button>
    </div>
  );

  const disabled = loading || !email.trim();
  let borderColor = '#e2e8f0';
  if (showFormatError) borderColor = '#ef4444';

  return (
    <div style={{ background: '#f0f4f3', minHeight: '100vh', direction: 'rtl' }}>
      <div style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', padding: '40px 24px 56px', textAlign: 'center' }}>
        <div style={{ fontSize: 44, marginBottom: 8 }}><Glyph e="🔐" /></div>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: '#fff', margin: 0 }}>שכחתי סיסמה</h1>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.8)', marginTop: 6 }}>
          כתבו את האימייל של החשבון ונשלח אליו קישור לאיפוס הסיסמה
        </div>
      </div>

      <div style={{ maxWidth: 420, margin: '-28px auto 0', padding: '0 20px 100px', position: 'relative', zIndex: 10 }}>
        <form noValidate onSubmit={e => { e.preventDefault(); void handleSubmit(); }}
          style={{ background: '#fff', borderRadius: 16, boxShadow: '0 8px 40px rgba(0,0,0,0.1)', padding: '28px 24px 24px' }}>
          <div style={{ marginBottom: 16 }}>
            <label htmlFor="fp-email" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', textAlign: 'right', marginBottom: 6 }}>כתובת אימייל</label>
            <input
              id="fp-email"
              value={email}
              onChange={e => { setEmail(e.target.value); setError(null); }}
              onBlur={() => setTouched(true)}
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              aria-invalid={showFormatError}
              aria-describedby={showFormatError ? 'fp-email-error' : undefined}
              style={{ width: '100%', padding: '14px 16px', border: `2px solid ${borderColor}`, borderRadius: 14, fontSize: 15, fontFamily: 'Heebo, sans-serif', direction: 'ltr', textAlign: 'left', outline: 'none', background: '#f8fafc', color: '#1a2e2a', boxSizing: 'border-box' }}
            />
            {showFormatError && (
              <div id="fp-email-error" role="alert" style={{ fontSize: 12, color: '#dc2626', fontWeight: 600, marginTop: 6 }}>
                כתובת האימייל לא תקינה. לדוגמה: name@example.com
              </div>
            )}
          </div>

          {error && (
            <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '10px 14px', color: '#b91c1c', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
              {error}
            </div>
          )}

          <button type="submit" disabled={disabled} aria-busy={loading}
            style={{ width: '100%', padding: '16px', border: 'none', borderRadius: 16, background: disabled ? '#e2e8f0' : 'linear-gradient(135deg, #0f172a, #1e293b)', color: disabled ? '#64748b' : '#fff', fontSize: 16, fontWeight: 800, cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'Heebo, sans-serif', transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            {loading ? <><Spinner size={16} /> שולח...</> : 'שליחת קישור לאיפוס'}
          </button>

          <button type="button" onClick={() => navigate('/Login')} style={{ width: '100%', padding: '12px', border: 'none', background: 'transparent', color: '#475569', fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginTop: 10 }}>
            חזרה להתחברות
          </button>
        </form>
      </div>
    </div>
  );
}
