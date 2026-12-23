import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { CONTACT_EMAIL } from '../utils/constants';

/**
 * Accessibility statement. It states what was done and what is known not to work, and claims no
 * certified conformance level: no external accessibility audit has been done.
 * OWNER DECISION: the accessibility coordinator's name and phone, and the result of a formal
 * audit (IS 5568 / WCAG 2.1 AA) if one is ordered, go in the marked places below.
 */
const ACCESSIBILITY_COORDINATOR: { name: string; phone: string } | null = null;

export default function AccessibilityStatement() {
  return (
    <InfoPage title="הצהרת נגישות" updated="דצמבר 2026">
      <InfoSection title="המחויבות שלנו">
        <p style={{ margin: 0 }}>
          אנחנו רוצים ש־Router יהיה שמיש לכל אחד, כולל אנשים עם מוגבלות. האתר נבנה מתוך כוונה לעמוד בתקן הישראלי
          ת״י 5568 ובהנחיות WCAG 2.1 ברמה AA. עדיין לא נעשתה בדיקת נגישות חיצונית, ולכן איננו מצהירים על עמידה מלאה בתקן.
        </p>
      </InfoSection>

      <InfoSection title="מה כבר נעשה">
        <ul style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>קישור „דלג לתוכן הראשי” בתחילת כל עמוד.</li>
          <li>מסגרת מיקוד גלויה בניווט במקלדת.</li>
          <li>תוויות לשדות הטפסים ולכפתורים שמוצג בהם רק סמל.</li>
          <li>הודעות שגיאה בטפסי ההרשמה, ההתחברות ואיפוס הסיסמה מוקראות לקוראי מסך.</li>
          <li>כיוון ימין לשמאל תקין, ואפשר להגדיל את הטקסט בדפדפן.</li>
          <li>כיבוד הגדרת „הפחתת תנועה” של מערכת ההפעלה.</li>
        </ul>
      </InfoSection>

      <InfoSection title="מגבלות ידועות">
        <ul style={{ margin: 0, paddingInlineStart: 20 }}>
          <li>המפה האינטראקטיבית אינה נגישה במלואה לקוראי מסך. אותם אתרים זמינים גם ברשימה בעמוד החיפוש.</li>
          <li>לחלק מהתמונות שמשתמשים העלו אין תיאור טקסטואלי.</li>
          <li>סרטונים שמשתמשים העלו אינם כוללים כתוביות.</li>
          <li>ייתכן שחלק מהרכיבים עדיין אינם נגישים במלואם במקלדת. נשמח לדיווח.</li>
        </ul>
      </InfoSection>

      <InfoSection title="נתקלתם בבעיה?">
        <p style={{ margin: 0 }}>
          נשמח לשמוע ולתקן. כתבו לנו ל־<a href={`mailto:${CONTACT_EMAIL}`} style={infoLink} dir="ltr">{CONTACT_EMAIL}</a>{' '}
          ותארו את העמוד והבעיה.
        </p>
        {ACCESSIBILITY_COORDINATOR && (
          <p style={{ margin: '8px 0 0' }}>
            רכז/ת הנגישות: {ACCESSIBILITY_COORDINATOR.name}, טלפון <span dir="ltr">{ACCESSIBILITY_COORDINATOR.phone}</span>
          </p>
        )}
      </InfoSection>
    </InfoPage>
  );
}
