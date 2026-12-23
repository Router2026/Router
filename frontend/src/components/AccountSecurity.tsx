import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { isValidEmail, passwordProblem, PASSWORD_HINT } from '../utils/validation';

/** Hebrew text for the account-change error codes the server sends. */
function accountError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  switch (code) {
    case 'WRONG_PASSWORD': return 'הסיסמה הנוכחית שגויה';
    case 'SAME_EMAIL': return 'זו כבר הכתובת של החשבון';
    case 'EMAIL_TAKEN': return 'הכתובת הזו כבר רשומה בחשבון אחר';
    case 'EMAIL_UNAVAILABLE': return 'שליחת אימייל לא זמינה כרגע. נסו שוב מאוחר יותר.';
    case 'RATE_LIMITED': return 'יותר מדי ניסיונות. נסו שוב מאוחר יותר.';
    case 'VALIDATION_ERROR': return 'חלק מהפרטים לא תקינים';
    default: return 'הפעולה נכשלה. נסו שוב בעוד רגע.';
  }
}

const card: React.CSSProperties = { marginTop: 24, background: '#fff', borderRadius: 18, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.06)' };
const label: React.CSSProperties = { display: 'block', fontSize: 13, fontWeight: 600, color: '#374151', margin: '12px 0 6px' };
const input: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e2e8f0', fontSize: 14, fontFamily: 'Heebo, sans-serif', boxSizing: 'border-box' };
const button: React.CSSProperties = { marginTop: 14, width: '100%', padding: 12, border: 'none', borderRadius: 12, background: '#0d9e6e', color: '#fff', fontFamily: 'Heebo, sans-serif', fontWeight: 800, fontSize: 15, cursor: 'pointer' };
const errorStyle: React.CSSProperties = { color: '#dc2626', fontSize: 13, marginTop: 8, fontWeight: 600 };

function ChangePassword() {
  const { loginWithToken, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = !current ? 'הזינו את הסיסמה הנוכחית' : passwordProblem(next) ?? (next !== confirm ? 'הסיסמאות החדשות אינן תואמות' : null);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      const session = await api.auth.changePassword(current, next);
      setCurrent(''); setNext(''); setConfirm('');
      // A password change ends every session, this one included: continue with the new one.
      const stayed = session.token
        ? await loginWithToken(session.token, session.refresh_token).then(() => true, () => false)
        : false;
      if (stayed) toast.success('הסיסמה עודכנה. מכשירים אחרים נותקו.');
      else { toast.success('הסיסמה עודכנה. התחברו מחדש עם הסיסמה החדשה.'); logout(); }
    } catch (err) {
      setError(accountError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="as-password-title" style={card}>
      <h2 id="as-password-title" style={{ fontSize: 16, fontWeight: 800, color: '#1a2e2a', margin: 0 }}>שינוי סיסמה</h2>
      <label htmlFor="as-current" style={label}>סיסמה נוכחית</label>
      <input id="as-current" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} style={{ ...input, direction: 'ltr' }} />
      <label htmlFor="as-new" style={label}>סיסמה חדשה</label>
      <input id="as-new" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} aria-describedby="as-new-hint" style={{ ...input, direction: 'ltr' }} />
      <div id="as-new-hint" style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>{PASSWORD_HINT}</div>
      <label htmlFor="as-confirm" style={label}>אימות סיסמה חדשה</label>
      <input id="as-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} style={{ ...input, direction: 'ltr' }} />
      {error && <div role="alert" style={errorStyle}>{error}</div>}
      <button type="submit" disabled={busy} style={{ ...button, opacity: busy ? 0.6 : 1 }}>{busy ? 'מעדכן...' : 'עדכון סיסמה'}</button>
    </form>
  );
}

function ChangeEmail({ currentEmail }: Readonly<{ currentEmail?: string }>) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = !isValidEmail(email) ? 'כתובת האימייל לא נראית תקינה' : !password ? 'הזינו את הסיסמה כדי לאשר' : null;
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      await api.auth.changeEmail(password, email.trim());
      setSentTo(email.trim());
      setPassword('');
    } catch (err) {
      setError(accountError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="as-email-title" style={card}>
      <h2 id="as-email-title" style={{ fontSize: 16, fontWeight: 800, color: '#1a2e2a', margin: 0 }}>שינוי כתובת אימייל</h2>
      {currentEmail && <div style={{ fontSize: 13, color: '#64748b', marginTop: 6 }}>הכתובת הנוכחית: <span dir="ltr">{currentEmail}</span></div>}
      {sentTo ? (
        <div role="status" style={{ marginTop: 12, background: '#f0fdf8', borderRadius: 12, padding: '12px 14px', fontSize: 14, color: '#065f46', lineHeight: 1.6 }}>
          שלחנו קישור אישור אל <strong dir="ltr">{sentTo}</strong>. הכתובת תוחלף רק אחרי שתלחצו עליו (תוקף: שעה).
          <button type="button" onClick={() => { setSentTo(null); setEmail(''); }}
            style={{ display: 'block', marginTop: 8, background: 'none', border: 'none', padding: 0, color: '#0d7a56', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
            שליחה לכתובת אחרת
          </button>
        </div>
      ) : (
        <>
          <label htmlFor="as-email" style={label}>כתובת חדשה</label>
          <input id="as-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} style={{ ...input, direction: 'ltr' }} />
          <label htmlFor="as-email-pw" style={label}>סיסמה נוכחית</label>
          <input id="as-email-pw" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} style={{ ...input, direction: 'ltr' }} />
          {error && <div role="alert" style={errorStyle}>{error}</div>}
          <button type="submit" disabled={busy} style={{ ...button, opacity: busy ? 0.6 : 1 }}>{busy ? 'שולח...' : 'שליחת קישור אישור'}</button>
        </>
      )}
    </form>
  );
}

/** Account settings: password and email. Placed in profile editing, above account deletion. */
export default function AccountSecurity({ email }: Readonly<{ email?: string }>) {
  return (
    <>
      <ChangePassword />
      <ChangeEmail currentEmail={email} />
    </>
  );
}
