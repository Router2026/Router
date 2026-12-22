import React from 'react';
import { Link } from 'react-router-dom';
import { InfoPage, infoLink } from '../components/InfoPage';
import { CONTACT_EMAIL } from '../utils/constants';
import Glyph from '../components/Glyph';

const BRAND = 'Router';


export default function TermsOfService() {

  const section = (title: string, children: React.ReactNode) => (
    <section style={{ marginBottom: 28 }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, color: '#1a2e2a', marginBottom: 10, fontFamily: 'Heebo, sans-serif' }}>
        {title}
      </h2>
      <div style={{ fontSize: 14, color: '#4a5568', lineHeight: 1.8, fontFamily: 'Heebo, sans-serif' }}>
        {children}
      </div>
    </section>
  );

  return (
    <InfoPage title="תנאי שימוש" updated="דצמבר 2026">

        {/* Disclaimer banner */}
        <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 12, padding: '14px 16px', marginBottom: 28, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <span style={{ fontSize: 18, flexShrink: 0 }}><Glyph e="⚠️" /></span>
          <p style={{ margin: 0, fontSize: 13, color: '#9a3412', lineHeight: 1.7, fontFamily: 'Heebo, sans-serif' }}>
            <strong>הצהרת אחריות:</strong> כל המידע, ההמלצות, המסלולים והמיקומים המוצגים באפליקציה זו מיועדים למטרות מידע בלבד ואינם מהווים ייעוץ מקצועי. המשתמשים אחראים להחלטותיהם ולבטיחותם האישית.
          </p>
        </div>

        {section('1. קבלת התנאים', (
          <p>
            בשימוש באפליקציה {BRAND}, אתם מסכימים לתנאי שימוש אלה. אם אינכם מסכימים לכל התנאים, אנא הימנעו משימוש בשירות.
          </p>
        ))}

        {section('2. תיאור השירות', (
          <p>
            {BRAND} היא פלטפורמה לתיירות ומסלולים המאפשרת למשתמשים לגלות מקומות עניין, לתכנן מסלולים, לשתף חוויות ולקבל המלצות מבוססות בינה מלאכותית. השירות מסופק "כמות שהוא" (as-is).
          </p>
        ))}

        {section('3. הגבלת אחריות', (
          <>
            <p>
              {BRAND} ומפעיליה אינם אחראים לכל נזק, אבדן, פציעה או אי-נוחות שעלולים לנבוע מהסתמכות על המידע, המסלולים, המיקומים או ההמלצות המוצגים באפליקציה.
            </p>
            <p style={{ marginTop: 10 }}>
              המשתמשים מחויבים לבדוק באופן עצמאי את התנאים בשטח, לוודא שהמסלול מתאים לרמת הכושר שלהם ולהצטייד ציוד מתאים לפני יציאה לטיול.
            </p>
          </>
        ))}

        {section('4. תוכן משתמשים', (
          <p>
            תוכן שתעלו לאפליקציה (תמונות, ביקורות, דיווחים) חייב להיות מדויק, לא פוגעני ועומד בכל החוקים הרלוונטיים. אתם מעניקים ל-{BRAND} רישיון לשימוש בתוכן זה לצורך הפעלת השירות.
          </p>
        ))}

        {section('5. קניין רוחני', (
          <p>
            כל הזכויות בתוכן המקורי של האפליקציה, כולל עיצוב, לוגו וקוד, שמורות ל-{BRAND}. אין להעתיק, לשכפל או להפיץ תוכן זה ללא אישור בכתב.
          </p>
        ))}

        {section('6. שינויים בתנאים', (
          <p>
            {BRAND} שומרת לעצמה את הזכות לעדכן תנאים אלה בכל עת. שימוש מתמשך בשירות לאחר פרסום שינויים מהווה קבלת התנאים המעודכנים.
          </p>
        ))}

        {section('7. יצירת קשר', (
          <p>
            לשאלות בנוגע לתנאי שימוש אלה, כתבו לנו ל־<a href={`mailto:${CONTACT_EMAIL}`} style={infoLink} dir="ltr">{CONTACT_EMAIL}</a>{' '}
            או ראו את <Link to="/about" style={infoLink}>עמוד אודות וצור קשר</Link>.
          </p>
        ))}
    </InfoPage>
  );
}
