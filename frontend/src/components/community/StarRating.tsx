import { useState } from 'react';

const STAR = '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2';

export default function StarRating({ value, onChange, readonly, size = 26 }: Readonly<{ value: number; onChange?: (v: number) => void; readonly?: boolean; size?: number }>) {
  const [hover, setHover] = useState(0);
  const star = (on: boolean, scale = false) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={on ? '#f59e0b' : 'none'} stroke={on ? '#f59e0b' : '#d1d5db'} strokeWidth="2"
      style={{ transition: 'transform 0.12s', transform: scale ? 'scale(1.25)' : 'scale(1)' }}>
      <polygon points={STAR} />
    </svg>
  );
  // Display-only stars are an image with one label, not five buttons.
  if (readonly && !onChange) {
    return <div role="img" aria-label={`דירוג ${value} מתוך 5`} style={{ display: 'flex', gap: 3 }}>{[1, 2, 3, 4, 5].map(i => <span key={i} style={{ lineHeight: 0 }}>{star(i <= Math.round(value))}</span>)}</div>;
  }
  return (
    <div role="radiogroup" aria-label="דירוג המסלול" style={{ display: 'flex', gap: 3 }}>
      {[1, 2, 3, 4, 5].map(i => (
        <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={i === 1 ? 'כוכב אחד' : `${i} כוכבים`} disabled={readonly}
          onClick={() => onChange?.(i)} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(0)}
          style={{ background: 'none', border: 'none', padding: 4, cursor: readonly ? 'default' : 'pointer', lineHeight: 0 }}>
          {star(i <= (hover || value), !readonly && i <= hover)}
        </button>
      ))}
    </div>
  );
}
