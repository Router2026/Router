import React, { useRef } from 'react';

/** "2026-12-06" → "06/12/2026" (Israeli order), whatever the browser's own locale. */
function formatDateIL(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/**
 * Date input that always reads dd/mm/yyyy. A native date input sits transparent on top, so tapping
 * opens the system calendar, but the text shown is ours (native inputs follow the browser's
 * locale, which shows mm/dd/yyyy on an English browser).
 */
export default function DateField({
  id, value, onChange, min, placeholder = 'בחירת תאריך', style, ariaDescribedBy,
}: Readonly<{
  id?: string; value: string; onChange: (iso: string) => void; min?: string; placeholder?: string;
  style?: React.CSSProperties; ariaDescribedBy?: string;
}>) {
  const ref = useRef<HTMLInputElement>(null);
  const open = () => { try { ref.current?.showPicker?.(); } catch { /* not allowed here; the tap still focuses */ } };
  // Placement on the wrapper; the look (border, padding, background) on the visible box.
  const { flex, width, margin, marginTop, marginBottom, ...look } = style ?? {};
  return (
    <div style={{ position: 'relative', flex, width, margin, marginTop, marginBottom }}>
      <div aria-hidden="true" style={{ ...look, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, color: value ? (style?.color ?? '#334155') : '#94a3b8' }}>
        <span dir="ltr" style={{ fontVariantNumeric: 'tabular-nums' }}>{value ? formatDateIL(value) : placeholder}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
      </div>
      <input
        ref={ref} id={id} type="date" lang="he-IL" value={value} min={min}
        aria-describedby={ariaDescribedBy}
        onChange={e => onChange(e.target.value)}
        onClick={open}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 0, padding: 0, margin: 0 }}
      />
    </div>
  );
}
