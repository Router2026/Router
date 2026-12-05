// Shared look for the build-it-yourself steps.

import type { CSSProperties } from 'react';

export const C = {
  ink: '#1a2e2a', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0',
  accent: '#0d9e6e', soft: '#f0fdf8', grad: 'linear-gradient(135deg, #0d9e6e, #0bba7e)',
} as const;

export const chip = (active: boolean): CSSProperties => ({
  padding: '6px 12px', borderRadius: 999, border: `1.5px solid ${active ? C.accent : C.line}`, background: active ? C.soft : '#fff',
  color: active ? C.accent : C.muted, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
  whiteSpace: 'nowrap', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5,
});
