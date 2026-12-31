// The search box of the community routes: completes route names, places, topics and creators while
// typing. The text stays the caller's and searches by itself; picking a row is a shortcut.
// Keyboard: arrows move, Enter picks the marked row (or closes the list), Escape closes.

import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Route, Search, Tag, User, X, type LucideIcon } from 'lucide-react';
import { api, type RouteSuggestion } from '../../api';
import { C } from './routeFacts';

const PAUSE_MS = 200;
const MIN_CHARS = 2;
const KINDS: Record<RouteSuggestion['type'], { icon: LucideIcon; label: string }> = {
  route: { icon: Route, label: 'מסלול' }, place: { icon: MapPin, label: 'מקום' }, topic: { icon: Tag, label: 'נושא' }, creator: { icon: User, label: 'יוצר' },
};

export default function RouteSearchBox({ value, onChange, onPick, onFocus }: Readonly<{
  value: string;
  onChange: (text: string) => void;
  onPick: (s: RouteSuggestion) => void;
  onFocus?: () => void;
}>) {
  const listId = useId();
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = value.trim();
  useEffect(() => {
    const t = setTimeout(() => setTerm(typed), PAUSE_MS);
    return () => clearTimeout(t);
  }, [typed]);

  const { data } = useQuery({
    queryKey: ['route-suggest', term],
    queryFn: () => api.publicTrips.suggest(term),
    enabled: open && typed.length >= MIN_CHARS && term === typed,
    staleTime: 5 * 60_000,
    retry: false, // a shortcut: when it fails, the search itself still works
    placeholderData: (prev, prevQuery) => (term.startsWith(String(prevQuery?.queryKey[1] ?? '\n')) ? prev : undefined),
  });
  const rows = open && typed.length >= MIN_CHARS && typed.startsWith(term) ? data ?? [] : [];
  const shown = rows.length > 0;
  const marked = active < rows.length ? active : -1;
  const close = () => { setOpen(false); setActive(-1); };
  const pick = (s: RouteSuggestion) => { close(); onPick(s); };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1; // -1 is the text itself, between the last row and the first
      setActive((marked + 1 + step + rows.length + 1) % (rows.length + 1) - 1);
    } else if (e.key === 'Enter') {
      if (marked >= 0) { e.preventDefault(); pick(rows[marked]); } else { close(); e.currentTarget.blur(); }
    } else if (e.key === 'Escape' && shown) { e.preventDefault(); close(); }
  };

  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '0 12px', minHeight: 44 }}>
      <Search size={16} color={C.faint} aria-hidden="true" style={{ flexShrink: 0 }} />
      <input value={value} role="combobox" aria-label="חיפוש מסלולים" placeholder="למשל: מפלים בגולן לזוג" autoComplete="off" enterKeyHint="search" maxLength={120}
        aria-autocomplete="list" aria-expanded={shown} aria-controls={shown ? listId : undefined}
        aria-activedescendant={marked >= 0 ? `${listId}-${marked}` : undefined}
        onChange={e => { onChange(e.target.value); setOpen(true); setActive(-1); }}
        onKeyDown={onKeyDown} onFocus={onFocus} onBlur={close}
        style={{ flex: 1, minWidth: 0, height: 40, border: 'none', outline: 'none', fontSize: 16, fontFamily: 'Heebo, sans-serif', color: C.ink, background: 'transparent' }} />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="ניקוי החיפוש" style={{ border: 'none', background: 'none', padding: 8, margin: -8, cursor: 'pointer', display: 'flex', color: C.muted }}>
          <X size={16} aria-hidden="true" />
        </button>
      )}
      {shown && (
        <ul id={listId} role="listbox" aria-label="הצעות חיפוש" onMouseDown={e => e.preventDefault() /* keeps the focus, so the click lands */}
          style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 1600, margin: 0, padding: 0, listStyle: 'none', maxHeight: 320, overflowY: 'auto', background: '#fff', border: `1px solid ${C.line}`, borderRadius: 14, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}>
          {rows.map((s, i) => {
            const { icon: Icon, label } = KINDS[s.type];
            return (
              <li key={`${s.type}-${s.route_id ?? s.text}`} id={`${listId}-${i}`} role="option" aria-selected={i === marked} onClick={() => pick(s)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 12px', borderTop: i ? `1px solid ${C.line}` : 'none', background: i === marked ? C.soft : '#fff', cursor: 'pointer' }}>
                <Icon size={15} color={C.accent} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.text}</span>
                <span style={{ fontSize: 12, color: C.muted, flexShrink: 0 }}>{label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
