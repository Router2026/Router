// A search box that completes place names from the site's own places while typing. The text stays
// the caller's: it keeps searching or filtering by it, and picking a name is a shortcut on top.
// Keyboard: arrows move, Enter picks the marked name (or closes the list), Escape closes.

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { api, type POI } from '../api';
import { C } from './route-builder/ui';

const PAUSE_MS = 200;
const MIN_CHARS = 2;
const MAX_CHARS = 60;

export default function PlaceSearchBox({
  value, onChange, onPick, region, hint, label, placeholder, boxStyle, inputStyle, before, after,
}: Readonly<{
  value: string;
  onChange: (text: string) => void;
  onPick: (place: POI) => void;
  /** Its places are offered first; the others still show. */
  region?: string;
  /** What picking does, at the end of a row ("הוספה"). */
  hint?: (place: POI) => string;
  label: string;
  placeholder: string;
  boxStyle: CSSProperties;
  inputStyle: CSSProperties;
  /** Icons and buttons inside the box, around the input. */
  before?: ReactNode;
  after?: ReactNode;
}>) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false); // only typing opens it: never a ?q= the page came with
  const [active, setActive] = useState(-1);

  const typed = value.trim();
  useEffect(() => {
    const t = setTimeout(() => setTerm(typed), PAUSE_MS);
    return () => clearTimeout(t);
  }, [typed]);

  const usable = typed.length >= MIN_CHARS && typed.length <= MAX_CHARS;
  const { data } = useQuery({
    queryKey: ['place-suggest', term, region ?? ''],
    queryFn: () => api.locations.suggest(term, region),
    enabled: open && usable && term === typed, // not for the text before the pause
    staleTime: 5 * 60_000,
    retry: false, // a shortcut: when it fails, the search itself still works
    // While the next letter is on its way, keep the list instead of blinking.
    placeholderData: (prev, prevQuery) => (term.startsWith(String(prevQuery?.queryKey[1] ?? '\n')) ? prev : undefined),
  });
  const places = open && usable && typed.startsWith(term) ? data ?? [] : [];
  const shown = places.length > 0;
  const marked = active < places.length ? active : -1;

  useEffect(() => {
    if (marked >= 0) listRef.current?.children[marked]?.scrollIntoView?.({ block: 'nearest' });
  }, [marked]);

  const close = () => { setOpen(false); setActive(-1); };
  const pick = (p: POI) => { close(); onPick(p); };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!shown) { if (e.key === 'ArrowDown') setOpen(true); return; }
      e.preventDefault();
      // -1 is the text itself, between the last name and the first.
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((marked + 1 + step + places.length + 1) % (places.length + 1) - 1);
    } else if (e.key === 'Enter') {
      if (marked >= 0) { e.preventDefault(); pick(places[marked]); } else close();
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault();
      close();
    }
  };

  return (
    <div style={{ ...boxStyle, position: 'relative' }}>
      {before}
      <input value={value} role="combobox" aria-label={label} placeholder={placeholder} autoComplete="off" enterKeyHint="search"
        aria-autocomplete="list" aria-expanded={shown} aria-controls={shown ? listId : undefined}
        aria-activedescendant={marked >= 0 ? `${listId}-${marked}` : undefined}
        onChange={e => { onChange(e.target.value); setOpen(true); setActive(-1); }}
        onKeyDown={onKeyDown} onBlur={close} style={inputStyle} />
      {after}
      {shown && (
        <ul ref={listRef} id={listId} role="listbox" aria-label="מקומות באתר"
          onMouseDown={e => e.preventDefault() /* keeps the focus in the box, so the click lands */}
          style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 1600, margin: 0, padding: 0, listStyle: 'none', maxHeight: 300, overflowY: 'auto', background: '#fff', border: `1px solid ${C.line}`, borderRadius: 14, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}>
          {places.map((p, i) => (
            <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={i === marked} onClick={() => pick(p)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderTop: i ? `1px solid ${C.line}` : 'none', background: i === marked ? C.soft : '#fff', cursor: 'pointer', textAlign: 'right' }}>
              <MapPin size={15} color={C.accent} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: C.ink }}>{p.name}</span>
                <span style={{ display: 'block', fontSize: 12, color: C.muted }}>{[p.category, p.region].filter(Boolean).join(' · ')}</span>
              </span>
              {hint && <span style={{ fontSize: 12, fontWeight: 700, color: C.accent, flexShrink: 0 }}>{hint(p)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
