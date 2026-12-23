import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { InfoPage, infoLink } from '../components/InfoPage';
import { api } from '../api';

type State = { kind: 'working' } | { kind: 'done'; email: string } | { kind: 'error'; message: string };

function errorText(code?: string): string {
  if (code === 'ALREADY_USED') return 'הקישור כבר נוצל, או שכתובת החשבון השתנתה מאז.';
  if (code === 'EMAIL_TAKEN') return 'הכתובת החדשה כבר רשומה בחשבון אחר.';
  if (code === 'INVALID_TOKEN') return 'הקישור לא תקין או שפג תוקפו (שעה). אפשר לבקש קישור חדש בהגדרות החשבון.';
  return 'לא הצלחנו לעדכן את הכתובת. נסו שוב בעוד רגע.';
}

/** Opened from the change-email message: applies the change once. Open sessions stay signed in. */
export default function ConfirmEmailChange() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<State>(token ? { kind: 'working' } : { kind: 'error', message: errorText('INVALID_TOKEN') });
  const ran = useRef(false);

  useEffect(() => {
    if (!token || ran.current) return;
    ran.current = true; // StrictMode runs effects twice; the link is single-use.
    api.auth.confirmEmailChange(token)
      .then(({ email }) => setState({ kind: 'done', email }))
      .catch(e => setState({ kind: 'error', message: errorText((e as { code?: string })?.code) }));
  }, [token]);

  return (
    <InfoPage title="אישור כתובת אימייל">
      {state.kind === 'working' && <p role="status">מעדכנים את הכתובת...</p>}
      {state.kind === 'done' && (
        <div role="status">
          <p style={{ margin: 0 }}>הכתובת עודכנה ל־<strong dir="ltr">{state.email}</strong>.</p>
          <p style={{ margin: '8px 0 0' }}>מעכשיו מתחברים עם הכתובת החדשה. <Link to="/Profile" style={infoLink}>לפרופיל</Link></p>
        </div>
      )}
      {state.kind === 'error' && <p role="alert" style={{ margin: 0, color: '#b91c1c' }}>{state.message}</p>}
    </InfoPage>
  );
}
