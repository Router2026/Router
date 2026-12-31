/**
 * Loading placeholder for a whole page: a header band and a few cards, with a shimmer.
 * Screen readers hear "טוען…" once (the shapes are hidden from them).
 */
const block = {
  background: 'linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%)',
  backgroundSize: '200% 100%',
  animation: 'shimmer 1.4s ease-in-out infinite',
  borderRadius: 14,
} as const;

export default function PageSkeleton({ header = true, cards = 3 }: Readonly<{ header?: boolean; cards?: number }>) {
  return (
    <div aria-busy="true" style={{ direction: 'rtl', minHeight: '60vh' }}>
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }} role="status">טוען…</span>
      {header && <div aria-hidden="true" style={{ ...block, borderRadius: 0, height: 150 }} />}
      <div className="wide-on-desktop" aria-hidden="true" style={{ maxWidth: 600, margin: '0 auto', padding: '20px 16px', display: 'grid', gap: 14 }}>
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} style={{ background: '#fff', borderRadius: 16, padding: 16, boxShadow: '0 2px 12px rgba(0,0,0,0.05)', display: 'grid', gap: 10 }}>
            <div style={{ ...block, height: 16, width: '40%' }} />
            <div style={{ ...block, height: 12, width: '90%' }} />
            <div style={{ ...block, height: 12, width: '70%' }} />
          </div>
        ))}
      </div>
    </div>
  );
}
