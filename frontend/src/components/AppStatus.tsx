// What the app shows while it can't show a page yet, so nothing is ever a blank white screen:
//   BootScreen        restoring the saved session (spinner + text from the first frame), or the
//                     restore failed (slow network) with "נסה שוב"
//   AppErrorBoundary  a page that failed to load or crashed: a message with "נסה שוב". A page
//                     chunk that is gone after a deploy reloads the app once by itself.
import React from 'react';
import Spinner from './Spinner';

const box: React.CSSProperties = {
  minHeight: '70vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
  gap: 14, padding: 24, direction: 'rtl', textAlign: 'center', fontFamily: 'Heebo, sans-serif', color: '#1a2e2a',
};
const primary: React.CSSProperties = {
  padding: '12px 28px', border: 'none', borderRadius: 14, background: '#0d9e6e', color: '#fff',
  fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', minHeight: 44,
};
const secondary: React.CSSProperties = { ...primary, background: '#fff', color: '#0d9e6e', border: '2px solid #0d9e6e' };

export function BootScreen({ failed = false, onRetry, label = 'משחזרים את החיבור לחשבון…' }: Readonly<{
  failed?: boolean; onRetry?: () => void; label?: string;
}>) {
  if (failed) {
    return (
      <div role="alert" style={box}>
        <div style={{ fontSize: 20, fontWeight: 800 }}>לא הצלחנו להתחבר לחשבון</div>
        <div style={{ fontSize: 15, color: '#475569', maxWidth: 320, lineHeight: 1.6 }}>
          החיבור לאינטרנט איטי או שהשרת לא ענה. החשבון שלך שמור, אפשר לנסות שוב.
        </div>
        <button type="button" onClick={onRetry} style={primary}>נסה שוב</button>
      </div>
    );
  }
  return (
    <output aria-live="polite" style={{ ...box, display: 'flex' }}>
      <Spinner size={28} color="#0d9e6e" />
      <span style={{ fontSize: 15, color: '#475569', fontWeight: 600 }}>{label}</span>
    </output>
  );
}

const CHUNK_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk \d+ failed/i;
const RELOAD_KEY = 'router_chunk_reload_at';

// eslint-disable-next-line react-refresh/only-export-components -- tested with the boundary
export function isChunkLoadError(err: unknown): boolean {
  return err instanceof Error && CHUNK_ERROR.test(`${err.name} ${err.message}`);
}

interface BoundaryState { error: Error | null }

export class AppErrorBoundary extends React.Component<Readonly<{ children: React.ReactNode; resetKey?: string }>, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState { return { error }; }

  componentDidCatch(error: Error) {
    // After a deploy the old page files are gone: reload once to get the new ones. The timestamp
    // stops a reload loop when the files are really missing.
    if (isChunkLoadError(error)) {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > 60_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        globalThis.location.reload();
        return;
      }
    }
    console.error('[AppErrorBoundary]', error);
  }

  componentDidUpdate(prev: Readonly<{ resetKey?: string }>) {
    // Moving to another page clears the error, so one broken page doesn't block the app.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const chunk = isChunkLoadError(this.state.error);
    return (
      <div role="alert" style={box}>
        <div style={{ fontSize: 20, fontWeight: 800 }}>{chunk ? 'הדף לא נטען' : 'משהו השתבש בדף הזה'}</div>
        <div style={{ fontSize: 15, color: '#475569', maxWidth: 320, lineHeight: 1.6 }}>
          {chunk ? 'ייתכן שהחיבור לאינטרנט נקטע או שיצאה גרסה חדשה של האתר.' : 'אפשר לנסות שוב או לחזור לדף הבית.'}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" onClick={() => globalThis.location.reload()} style={primary}>נסה שוב</button>
          <button type="button" onClick={() => { globalThis.location.href = '/'; }} style={secondary}>לדף הבית</button>
        </div>
      </div>
    );
  }
}
