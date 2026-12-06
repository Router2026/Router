import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSessionState } from './useSessionState';

describe('useSessionState', () => {
  beforeEach(() => sessionStorage.clear());

  it('comes back after the page unmounts (open a place, press back)', () => {
    const first = renderHook(() => useSessionState<{ id: number } | null>('t.plan', null));
    act(() => first.result.current[1]({ id: 7 }));
    first.unmount();
    const again = renderHook(() => useSessionState<{ id: number } | null>('t.plan', null));
    expect(again.result.current[0]).toEqual({ id: 7 });
  });

  it('setting it back to the initial value clears it', () => {
    const { result } = renderHook(() => useSessionState('t.q', ''));
    act(() => result.current[1]('מים'));
    expect(sessionStorage.getItem('router:t.q')).toBe('"מים"');
    act(() => result.current[1](''));
    expect(sessionStorage.getItem('router:t.q')).toBeNull();
  });

  it('ignores a stored value it cannot read', () => {
    sessionStorage.setItem('router:t.bad', '{nope');
    const { result } = renderHook(() => useSessionState('t.bad', 5));
    expect(result.current[0]).toBe(5);
  });
});
