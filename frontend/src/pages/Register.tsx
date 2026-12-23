import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api, type AppStats, type Region } from '../api';
import Glyph from '../components/Glyph';
import { toast } from 'sonner';
import { isValidEmail, passwordProblem, MIN_PASSWORD_LENGTH, PASSWORD_HINT } from '../utils/validation';

function StrengthBar({ password }: { password: string }) {
  const score = [/.{6,}/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(password)).length;
  const labels = ['', 'חלשה', 'בינונית', 'חזקה', 'מצוינת'];
  const colors = ['#e2e8f0', '#ef4444', '#f59e0b', '#0d9e6e', '#059669'];
  if (!password) return null;
  return (
    <div style={{ marginBottom: 16, direction: 'rtl' }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
        {[1, 2, 3, 4].map(i => (
          <div key={i} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= score ? colors[score] : '#e2e8f0', transition: 'background 0.3s' }} />
        ))}
      </div>
      <div style={{ fontSize: 11, color: colors[score], fontWeight: 700, textAlign: 'right' }}>
        {score > 0 && `חוזק סיסמה: ${labels[score]}`}
      </div>
    </div>
  );
}

const USERNAME_RE = /^\w{3,20}$/;

// ── Module-level validation helpers ──────────────────────────────────────────

type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

function validateIdentity(fullName: string, username: string, usernameStatus: UsernameStatus): string | null {
  if (!fullName.trim()) return 'אנא הכניסו שם מלא';
  if (!username || !USERNAME_RE.test(username)) return 'שם משתמש לא תקין (3-20 תווים, אנגלית/מספרים/_)';
  if (usernameStatus === 'taken') return 'שם המשתמש תפוס';
  if (usernameStatus === 'checking') return 'ממתין לבדיקת שם משתמש...';
  return null;
}

function validateCredentials(email: string, password: string, confirm: string, agreedToTerms: boolean): string | null {
  if (!isValidEmail(email)) return 'אנא הכניסו כתובת אימייל תקינה';
  const pw = passwordProblem(password);
  if (pw) return pw;
  if (password !== confirm) return 'הסיסמאות אינן תואמות';
  if (!agreedToTerms) return 'יש לאשר את תנאי השימוש ומדיניות הפרטיות כדי להמשיך';
  return null;
}

/** The server's English errors, in Hebrew. */
function registerErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (code === 'CONFLICT') return 'האימייל או שם המשתמש כבר רשומים. אפשר להתחבר או לאפס סיסמה.';
  if (code === 'RATE_LIMITED') return 'יותר מדי ניסיונות הרשמה. נסו שוב בעוד שעה.';
  if (code === 'VALIDATION_ERROR') return 'חלק מהפרטים לא תקינים. בדקו את האימייל, שם המשתמש והסיסמה.';
  const msg = (e as Error)?.message;
  return msg && /[\u0590-\u05FF]/.test(msg) ? msg : 'ההרשמה נכשלה. נסו שוב בעוד רגע.';
}

function getUsernameStatusIcon(usernameStatus: UsernameStatus): string {
  if (usernameStatus === 'checking') return '⏳';
  if (usernameStatus === 'available') return '✅';
  return '❌';
}

function getConfirmBorderColor(confirm: string, password: string): string {
  if (confirm && confirm !== password) return '#ef4444';
  if (confirm && confirm === password) return '#0d9e6e';
  return '#e2e8f0';
}

function scheduleUsernameCheck(
  username: string,
  debounceRef: React.RefObject<ReturnType<typeof setTimeout> | null>,
  setUsernameStatus: (s: UsernameStatus) => void,
) {
  if (debounceRef.current) { clearTimeout(debounceRef.current); }
  debounceRef.current = setTimeout(async () => {
    try {
      const available = await api.auth.checkUsername(username);
      setUsernameStatus(available ? 'available' : 'taken');
    } catch { setUsernameStatus('idle'); }
  }, 500);
}

export default function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle');
  const [email, setEmail] = useState('');
  // The email field is marked once the user leaves it with a malformed address, not while typing.
  const [emailTouched, setEmailTouched] = useState(false);
  const emailInvalid = emailTouched && !!email.trim() && !isValidEmail(email);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [stats, setStats] = useState<AppStats | null>(null);

  useEffect(() => {
    api.regions.list().then(setRegions).catch(() => { });
    api.users.stats().then(setStats).catch(() => { });
  }, []);

  // Real numbers or nothing: the block stays hidden until the counts arrive (no "..." forever).
  const totalLocations = stats?.total_locations ?? 0;
  const totalRegions = stats?.total_regions || regions.length;
  const locationsLabel = totalLocations.toLocaleString('he-IL');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!username) { setUsernameStatus('idle'); return; }
    if (!USERNAME_RE.test(username)) { setUsernameStatus('invalid'); return; }
    setUsernameStatus('checking');
    scheduleUsernameCheck(username, debounceRef, setUsernameStatus);
    const scheduled = debounceRef.current;
    return () => { if (scheduled) clearTimeout(scheduled); };
  }, [username]);

  const validate = () =>
    validateIdentity(fullName, username, usernameStatus) ??
    validateCredentials(email, password, confirm, agreedToTerms);

  const handleSubmit = async () => {
    const err = validate();
    if (err) { setError(err); return; }
    setError(null);
    setLoading(true);
    try {
      await register(email.trim(), password, fullName.trim(), username.trim().toLowerCase());
      setSuccess(true);
    } catch (e) {
      setError(registerErrorMessage(e));
      setLoading(false);
    }
  };

  const inputBase: React.CSSProperties = {
    width: '100%', padding: '14px 16px', border: '2px solid #e2e8f0',
    borderRadius: 14, fontSize: 15, fontFamily: 'Heebo, sans-serif',
    textAlign: 'right', outline: 'none', background: '#f8fafc',
    color: '#1a2e2a', boxSizing: 'border-box', direction: 'rtl',
    transition: 'border-color 0.2s',
  };

  const usernameColor = { idle: '#e2e8f0', checking: '#f59e0b', available: '#0d9e6e', taken: '#ef4444', invalid: '#ef4444' }[usernameStatus];
  const usernameHint = { idle: '', checking: 'בודק זמינות...', available: '✓ שם משתמש פנוי', taken: '✗ שם משתמש תפוס', invalid: '✗ 3-20 תווים: אנגלית, מספרים, _ בלבד' }[usernameStatus];
  const usernameStatusIcon = getUsernameStatusIcon(usernameStatus);
  const confirmBorderColor = getConfirmBorderColor(confirm, password);

  if (success) return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#f0f4f3', gap: 16, direction: 'rtl', padding: 24 }}>
      <div style={{ fontSize: 72 }}><Glyph e="📧" /></div>
      <div style={{ fontSize: 24, fontWeight: 800, color: '#0d9e6e' }}>בדוק את האימייל שלך!</div>
      <div style={{ fontSize: 15, color: '#64748b', textAlign: 'center', maxWidth: 320 }}>
        שלחנו קישור אימות לכתובת <strong>{email}</strong>.<br />לחצו על הקישור כדי להפעיל את החשבון שלך.
      </div>
      <div style={{ fontSize: 13, color: '#64748b', textAlign: 'center' }}>
        לא קיבלת? בדוק תיקיית ספאם או{' '}
        <button onClick={async () => {
          try { await api.auth.resendVerification(email); toast.success('שלחנו שוב את קישור האימות'); } catch { toast.error('השליחה נכשלה. נסו שוב בעוד דקה.'); }
        }} style={{ background: 'none', border: 'none', color: '#0d9e6e', cursor: 'pointer', fontWeight: 700, fontSize: 13, padding: 0 }}>שלח שוב</button>
      </div>
      <button onClick={() => navigate('/Login')} style={{ marginTop: 8, padding: '12px 28px', background: '#0d9e6e', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
        כניסה לחשבון
      </button>
    </div>
  );

  return (
    <div style={{ background: '#f0f4f3', minHeight: '100vh', direction: 'rtl' }}>
      <div style={{ background: 'linear-gradient(135deg, #0d9e6e 0%, #059669 100%)', padding: '40px 24px 76px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: -30, right: -30, width: 120, height: 120, borderRadius: '50%', background: 'rgba(255,255,255,0.08)' }} />
        <div style={{ position: 'absolute', bottom: -20, left: -20, width: 80, height: 80, borderRadius: '50%', background: 'rgba(255,255,255,0.06)' }} />
        <img src="/icons/icon-192.png" alt="" width={64} height={64} style={{ width: 64, height: 64, borderRadius: '50%', display: 'block', margin: '0 auto 10px', boxShadow: '0 6px 20px rgba(0,0,0,0.18)', border: '3px solid rgba(255,255,255,0.85)' }} />
        <div style={{ fontSize: 26, fontWeight: 800, color: '#fff', letterSpacing: -0.5 }}>הצטרף ל-Router</div>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.82)', marginTop: 6 }}>גלו מסלולים, שתפו חוויות וצרו מסלולים חדשים</div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
          {['דיווחים בזמן אמת', 'שמרו מסלולים', 'כתבו ביקורות'].map(b => (
            <span key={b} style={{ background: 'rgba(255,255,255,0.18)', color: '#fff', borderRadius: 16, padding: '4px 12px', fontSize: 12, fontWeight: 600 }}>{b}</span>
          ))}
        </div>
      </div>

      <div style={{ maxWidth: 420, margin: '0 auto', padding: '0 20px 100px', position: 'relative' }}>

        {/* ── Quick Stats: real counts only, hidden until loaded ── */}
        <div style={{ marginTop: -40, marginBottom: 24, zIndex: 10, minHeight: 16 }}>
          {totalLocations > 0 && (
            <div style={{ background: '#fff', borderRadius: 16, padding: '18px 20px', boxShadow: '0 8px 30px rgba(0,0,0,0.12)', display: 'grid', gridTemplateColumns: totalRegions > 0 ? 'repeat(2, 1fr)' : '1fr', textAlign: 'center' }}>
              {[
                { value: locationsLabel, label: 'אתרים', icon: '🗺️', show: true },
                { value: String(totalRegions), label: 'אזורים', icon: '📍', show: totalRegions > 0 },
              ].filter(s => s.show).map(s => (
                <div key={s.label}>
                  <div style={{ fontSize: 22, marginBottom: 4 }}><Glyph e={s.icon} /></div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#0d9e6e' }}>{s.value}</div>
                  <div style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>{s.label}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 8px 40px rgba(0,0,0,0.06)', padding: '28px 24px 24px', position: 'relative', zIndex: 10 }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: '#1a2e2a', textAlign: 'right', marginBottom: 22 }}>יצירת חשבון חדש</div>

          {/* Username */}
          <div style={{ marginBottom: 12 }}>
            <label htmlFor="register-username" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#64748b', textAlign: 'right', marginBottom: 6 }}>שם משתמש *</label>
            <div style={{ position: 'relative' }}>
              <input
                id="register-username"
                value={username}
                onChange={e => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                placeholder="israel_123"
                style={{ ...inputBase, direction: 'ltr', textAlign: 'left', borderColor: usernameColor, paddingRight: 44 }}
              />
              {usernameStatus !== 'idle' && (
                <div style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', fontSize: 16 }}>
                  <Glyph e={usernameStatusIcon} />
                </div>
              )}
            </div>
            {usernameHint && <div style={{ fontSize: 11, color: usernameColor, fontWeight: 700, textAlign: 'right', marginTop: 4 }}>{usernameHint}</div>}
          </div>

          {/* Full name */}
          <div style={{ marginBottom: 12 }}>
            <label htmlFor="register-fullname" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#64748b', textAlign: 'right', marginBottom: 6 }}>שם מלא *</label>
            <input id="register-fullname" value={fullName} onChange={e => setFullName(e.target.value)} placeholder="ישראל ישראלי" style={inputBase}
              onFocus={e => (e.target.style.borderColor = '#0d9e6e')} onBlur={e => (e.target.style.borderColor = '#e2e8f0')} />
          </div>

          {/* Email */}
          <div style={{ marginBottom: 12 }}>
            <label htmlFor="register-email" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#64748b', textAlign: 'right', marginBottom: 6 }}>אימייל *</label>
            <input id="register-email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" type="email"
              autoComplete="email" inputMode="email"
              aria-invalid={emailInvalid} aria-describedby={emailInvalid ? 'register-email-error' : undefined}
              style={{ ...inputBase, direction: 'ltr', textAlign: 'left', borderColor: emailInvalid ? '#ef4444' : '#e2e8f0' }}
              onFocus={e => { if (!emailInvalid) e.target.style.borderColor = '#0d9e6e'; }}
              onBlur={e => { setEmailTouched(true); e.target.style.borderColor = email.trim() && !isValidEmail(email) ? '#ef4444' : '#e2e8f0'; }} />
            {emailInvalid && <div id="register-email-error" style={{ fontSize: 12, color: '#dc2626', fontWeight: 700, textAlign: 'right', marginTop: 4 }}>כתובת האימייל לא נראית תקינה. לדוגמה: <span dir="ltr">name@example.com</span></div>}
          </div>

          {/* Password */}
          <div style={{ marginBottom: 4 }}>
            <label htmlFor="register-password" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#64748b', textAlign: 'right', marginBottom: 6 }}>סיסמה *</label>
            <div style={{ position: 'relative' }}>
              <input id="register-password" value={password} onChange={e => setPassword(e.target.value)} placeholder={`לפחות ${MIN_PASSWORD_LENGTH} תווים`}
                autoComplete="new-password" aria-describedby="register-password-hint"
                type={showPass ? 'text' : 'password'} style={{ ...inputBase, paddingLeft: 44, direction: 'ltr', textAlign: 'left' }}
                onFocus={e => (e.target.style.borderColor = '#0d9e6e')} onBlur={e => (e.target.style.borderColor = '#e2e8f0')} />
              <button type="button" onClick={() => setShowPass(!showPass)} aria-label={showPass ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'} aria-pressed={showPass} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: 4 }}>
                {showPass
                  ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" /><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
                  : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                }
              </button>
            </div>
          </div>

          <div id="register-password-hint" style={{ fontSize: 11, color: '#64748b', textAlign: 'right', marginTop: 4 }}>{PASSWORD_HINT}</div>
          <StrengthBar password={password} />

          {/* Confirm */}
          <div style={{ marginBottom: 20 }}>
            <label htmlFor="register-confirm" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#64748b', textAlign: 'right', marginBottom: 6 }}>אימות סיסמה *</label>
            <div style={{ position: 'relative' }}>
              <input id="register-confirm" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="הכניסו סיסמה שוב"
                type={showPass ? 'text' : 'password'}
                style={{ ...inputBase, paddingRight: 44, borderColor: confirmBorderColor }}
                onFocus={e => { if (!confirm || confirm === password) { e.target.style.borderColor = '#0d9e6e'; } }}
                onBlur={e => { e.target.style.borderColor = confirmBorderColor; }} />
              {confirm && <div style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', fontSize: 16 }}>{confirm === password ? <Glyph e="✅" /> : <Glyph e="❌" />}</div>}
            </div>
            {confirm && confirm !== password && <div style={{ fontSize: 11, color: '#ef4444', textAlign: 'right', marginTop: 4 }}>הסיסמאות אינן תואמות</div>}
          </div>

          {/* Privacy policy agreement */}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 20, direction: 'rtl' }}>
            <button type="button" role="checkbox" aria-checked={agreedToTerms} aria-labelledby="register-consent"
              onClick={() => setAgreedToTerms(v => !v)}
              style={{ flexShrink: 0, width: 22, height: 22, borderRadius: 6, border: `2px solid ${agreedToTerms ? '#0d9e6e' : '#cbd5e1'}`, background: agreedToTerms ? '#0d9e6e' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s', marginTop: 1, cursor: 'pointer', padding: 0 }}>
              {agreedToTerms && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
            </button>
            <span id="register-consent" style={{ fontSize: 13, color: '#374151', lineHeight: 1.6 }}>
              קראתי ואני מסכים/ה ל<a href="/terms" target="_blank" rel="noopener noreferrer"
                style={{ color: '#0d7a56', fontWeight: 700, textDecoration: 'underline' }}>תנאי השימוש</a>{' '}
              ול<a href="/privacy.html" target="_blank" rel="noopener noreferrer"
                style={{ color: '#0d7a56', fontWeight: 700, textDecoration: 'underline' }}>מדיניות הפרטיות</a> של Router
            </span>
          </div>

          {error && (
            <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '12px 16px', color: '#dc2626', fontSize: 13, fontWeight: 600, marginBottom: 16, textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <span><Glyph e="⚠️" /></span> {error}
            </div>
          )}

          <button onClick={handleSubmit} disabled={loading || usernameStatus === 'taken' || usernameStatus === 'checking'}
            style={{ width: '100%', padding: '16px', border: 'none', borderRadius: 16, background: loading ? '#e2e8f0' : 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: loading ? '#94a3b8' : '#fff', fontSize: 16, fontWeight: 800, cursor: loading ? 'not-allowed' : 'pointer', fontFamily: 'Heebo, sans-serif', boxShadow: loading ? 'none' : '0 8px 20px rgba(13,158,110,0.3)', transition: 'all 0.2s' }}>
            {loading
              ? <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>יוצר חשבון...</span>
              : 'יצירת חשבון'}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '18px 0' }}>
            <div style={{ flex: 1, height: 1, background: '#e2e8f0' }} />
            <span style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>כבר יש לך חשבון?</span>
            <div style={{ flex: 1, height: 1, background: '#e2e8f0' }} />
          </div>

          <button onClick={() => navigate('/Login')}
            style={{ width: '100%', padding: '14px', border: '2px solid #0d9e6e', borderRadius: 16, background: '#fff', color: '#0d9e6e', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', transition: 'all 0.15s' }}
            onMouseEnter={e => { (e.currentTarget.style.background = '#f0fdf8'); }}
            onMouseLeave={e => { (e.currentTarget.style.background = '#fff'); }}>
            כניסה לחשבון קיים
          </button>

        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}