import { Link } from 'react-router-dom';
import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { CONTACT_EMAIL } from '../utils/constants';

/** About Router and how to reach the team. Facts only: what the app does and where its data comes from. */
export default function About() {
  return (
    <InfoPage title="אודות Router וצור קשר">
      <InfoSection title="מה זה Router">
        <p style={{ margin: 0 }}>
          Router הוא אתר לגילוי אתרי טבע וטיולים בישראל ולתכנון יום טיול: חיפוש ומפה של אתרים, דפי אתר עם מידע מעשי,
          דיווחים מהשטח וביקורות של מטיילים, בונה מסלולים ותכנון קבוצתי.
        </p>
      </InfoSection>

      <InfoSection title="מאיפה המידע">
        <ul style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>מאגרים פתוחים: OpenStreetMap, data.gov.il, קק״ל ומפת הטיולים של ישראל (Israel Hiking Map).</li>
          <li>דירוגי Google מסומנים כ־Google, ודירוגי משתמשי Router מסומנים כ־Router.</li>
          <li>מקומות, דיווחים וביקורות שמשתמשים מוסיפים.</li>
        </ul>
        <p style={{ margin: '8px 0 0' }}>
          המידע עשוי להיות חלקי או לא מעודכן. לפני יציאה לשטח כדאי לבדוק מול הגורם המפעיל. ראו גם
          את <Link to="/disclaimer" style={infoLink}>ההסתייגות המשפטית</Link>.
        </p>
      </InfoSection>

      <InfoSection title="צור קשר">
        <p style={{ margin: 0 }}>
          לשאלות, הצעות, תיקון מידע על אתר, בקשות פרטיות ונגישות:{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} style={infoLink} dir="ltr">{CONTACT_EMAIL}</a>
        </p>
        <p style={{ margin: '8px 0 0' }}>
          טעות בדף של אתר מסוים? אפשר גם לדווח עליה מדף האתר עצמו.
        </p>
      </InfoSection>

      <InfoSection title="החשבון שלכם">
        <p style={{ margin: 0 }}>
          איך מוחקים חשבון ומה נמחק: <Link to="/delete-account" style={infoLink}>מחיקת חשבון</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
