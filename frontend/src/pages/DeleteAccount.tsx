import { Link } from 'react-router-dom';
import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { CONTACT_EMAIL } from '../utils/constants';
import { useAuth } from '../context/AuthContext';

/**
 * Public account-deletion page (app stores ask for a web link). It describes the existing flow in
 * profile settings and what the privacy policy says happens to the data; it adds no new policy.
 */
export default function DeleteAccount() {
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;
  return (
    <InfoPage title="מחיקת חשבון">
      <InfoSection title="מוחקים מתוך האתר">
        <ol style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>התחברו לחשבון.</li>
          <li>היכנסו לפרופיל ובחרו „עריכה”.</li>
          <li>בתחתית העמוד, באזור „מחיקת חשבון”, הקלידו את משפט האישור ולחצו על מחיקה.</li>
        </ol>
        <p style={{ margin: '12px 0 0' }}>
          {signedIn
            ? <Link to="/profile/edit" style={infoLink}>מעבר להגדרות החשבון</Link>
            : <Link to="/Login" state={{ from: { pathname: '/profile/edit' } }} style={infoLink}>התחברות כדי למחוק את החשבון</Link>}
        </p>
      </InfoSection>

      <InfoSection title="אין לכם גישה לחשבון?">
        <p style={{ margin: 0 }}>
          שלחו בקשת מחיקה מכתובת הדוא״ל הרשומה בחשבון אל{' '}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('בקשה למחיקת חשבון')}`} style={infoLink} dir="ltr">{CONTACT_EMAIL}</a>.
        </p>
      </InfoSection>

      <InfoSection title="מה נמחק">
        <p style={{ margin: 0 }}>
          כמפורט ב<Link to="/privacy" style={infoLink}>מדיניות הפרטיות</Link>: המידע האישי נמחק תוך 30 יום ממחיקת החשבון.
          חלק מהתוכן שיצרתם, כמו ביקורות ודיווחים, עשוי להישמר בלי שיוך אליכם.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
