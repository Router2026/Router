// Small inline spinner for buttons that wait on the server (publish, comment, report).
// Carries its own keyframes so it works on any page.

export default function Spinner({ size = 14, color = 'currentColor' }: Readonly<{ size?: number; color?: string }>) {
  return (
    <>
      <style>{'@keyframes router-spin { to { transform: rotate(360deg); } }'}</style>
      <svg
        width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3"
        strokeLinecap="round" aria-hidden="true"
        style={{ animation: 'router-spin 0.8s linear infinite', flexShrink: 0, verticalAlign: 'middle' }}
      >
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
    </>
  );
}
