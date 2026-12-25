// Reordering a vertical list by dragging a handle, with a mouse or a finger. The list scrolls the page
// near the screen's edges. Each handle calls `grab` on pointer down and passes on the other pointer
// events; it needs `touch-action: none`. Pair it with buttons for keyboard users.

import { useEffect, useRef, useState, type RefObject } from 'react';

const EDGE_PX = 90;
const SCROLL_PX = 12;

export function useDragReorder(listRef: RefObject<HTMLElement | null>, onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const live = useRef<{ from: number; to: number; y: number; frame: number } | null>(null);
  useEffect(() => () => { if (live.current) cancelAnimationFrame(live.current.frame); }, []);

  /** Where the dragged item would land: how many of the others are above the pointer. */
  const update = () => {
    const d = live.current;
    if (!d || !listRef.current) return;
    const to = [...listRef.current.children].filter((el, i) => {
      const r = el.getBoundingClientRect();
      return i !== d.from && r.top + r.height / 2 < d.y;
    }).length;
    if (to !== d.to) { d.to = to; setDrag({ from: d.from, to }); }
  };

  const tick = () => {
    const d = live.current;
    if (!d) return;
    if (d.y < EDGE_PX) window.scrollBy(0, -SCROLL_PX);
    else if (d.y > window.innerHeight - EDGE_PX) window.scrollBy(0, SCROLL_PX);
    update();
    d.frame = requestAnimationFrame(tick);
  };

  const end = (commit: boolean) => {
    const d = live.current;
    if (!d) return;
    cancelAnimationFrame(d.frame);
    live.current = null;
    setDrag(null);
    if (commit && d.to !== d.from) onMove(d.from, d.to);
  };

  const grab = (e: React.PointerEvent<HTMLElement>, i: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    live.current = { from: i, to: i, y: e.clientY, frame: requestAnimationFrame(tick) };
    setDrag({ from: i, to: i });
  };
  const follow = (e: React.PointerEvent<HTMLElement>) => {
    if (!live.current) return;
    live.current.y = e.clientY;
    update();
  };

  /** On which side of item `i` the dragged one would land, if next to it. */
  const dropSide = (i: number, count: number): 'before' | 'after' | null => {
    if (!drag || drag.to === drag.from || i === drag.from) return null;
    const among = i > drag.from ? i - 1 : i;
    if (among === drag.to) return 'before';
    return among === count - 2 && drag.to === count - 1 ? 'after' : null;
  };

  return { grab, follow, drop: () => end(true), cancel: () => end(false), dragging: drag?.from ?? null, dropSide };
}
