import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { clearSession, useKeptOnlyOnBack, useSessionState } from './useSessionState';

const nav = vi.hoisted(() => ({ type: 'POP' as 'POP' | 'PUSH' | 'REPLACE' }));
vi.mock('react-router-dom', () => ({ useNavigationType: () => nav.type }));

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

describe('useKeptOnlyOnBack', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem('router:p.plan', '{"id":1}');
    sessionStorage.setItem('router:other.x', '1');
  });

  it('back (POP) brings the kept plan back', () => {
    nav.type = 'POP';
    const { result } = renderHook(() => { useKeptOnlyOnBack('p.'); return useSessionState('p.plan', null); });
    expect(result.current[0]).toEqual({ id: 1 });
  });

  it('arriving from the menu or a link (PUSH) starts fresh, and only for this page', () => {
    nav.type = 'PUSH';
    const { result } = renderHook(() => { useKeptOnlyOnBack('p.'); return useSessionState('p.plan', null); });
    expect(result.current[0]).toBeNull();
    expect(sessionStorage.getItem('router:other.x')).toBe('1');
  });

  it('sign-out clears everything', () => {
    clearSession();
    expect(sessionStorage.length).toBe(0);
  });
});
