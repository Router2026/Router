// A section or page whose data didn't load: says so and offers "נסה שוב".
// Use it wherever a failed request would otherwise look like "nothing here", "not found",
// or a skeleton that never ends.
import Spinner from './Spinner';

export default function LoadError({ message, onRetry, busy = false, page = false }: Readonly<{
  message: string; onRetry: () => void;
  /** The retry is running. */
  busy?: boolean;
  /** Fills the page instead of one section. */
  page?: boolean;
}>) {
  return (
    <div role="alert" style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10,
      padding: page ? 24 : '18px 16px', minHeight: page ? '60vh' : undefined, textAlign: 'center',
      direction: 'rtl', fontFamily: 'Heebo, sans-serif',
    }}>
      <div style={{ fontSize: page ? 17 : 14, fontWeight: 700, color: '#1a2e2a' }}>{message}</div>
      <div style={{ fontSize: 13, color: '#475569' }}>החיבור איטי או שהשרת לא ענה.</div>
      <button type="button" onClick={onRetry} disabled={busy} aria-busy={busy} style={{
        display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '10px 24px', border: 'none',
        borderRadius: 12, background: '#0d9e6e', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
      }}>
        {busy && <Spinner size={14} />} נסה שוב
      </button>
    </div>
  );
}
