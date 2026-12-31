/** Up to three styles for a route. Used on the review page and in the publish dialog. */
import { MAX_TRIP_STYLES, TRIP_STYLES, toggleStyle } from '../utils/tripStyles';

export default function StylePicker({ styles, onChange }: Readonly<{ styles: string[]; onChange: (styles: string[]) => void }>) {
  const full = styles.length >= MAX_TRIP_STYLES;
  return (
    <fieldset style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 6, padding: 0 }}>סגנון (עד {MAX_TRIP_STYLES})</legend>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {TRIP_STYLES.map(st => {
          const active = styles.includes(st);
          const off = full && !active;
          return (
            <button key={st} type="button" aria-pressed={active} disabled={off} onClick={() => onChange(toggleStyle(styles, st))}
              style={{ padding: '6px 14px', borderRadius: 16, border: `2px solid ${active ? '#0d9e6e' : '#e2e8f0'}`, background: active ? '#0d9e6e15' : '#fff', color: active ? '#0d9e6e' : '#64748b', fontFamily: 'Heebo, sans-serif', fontWeight: active ? 700 : 500, fontSize: 12, cursor: off ? 'default' : 'pointer', opacity: off ? 0.5 : 1 }}>
              {st}
            </button>
          );
        })}
      </div>
      <div aria-live="polite" style={{ fontSize: 12, color: '#64748b', marginTop: full ? 6 : 0 }}>{full ? 'בחרתם 3 סגנונות. כדי להחליף, בטלו אחד מהם.' : ''}</div>
    </fieldset>
  );
}
