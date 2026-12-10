// A route's cover: up to 3 stop photos, the first one big. Shared by the My Trips card and the
// share sheet (the link preview image the server makes follows the same layout).

export default function PhotoCollage({ images }: Readonly<{ images: readonly string[] }>) {
  if (!images.length) return null;
  return (
    // minmax(0, …) so a tall photo can't stretch its track past the cover's height
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: images.length === 1 ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 1fr)', gridTemplateRows: images.length === 3 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: 2 }}>
      {images.map((src, i) => (
        <img key={src} src={src} alt="" loading="lazy" decoding="async"
          onError={e => { e.currentTarget.style.visibility = 'hidden'; }}
          style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'block', objectFit: 'cover', gridRow: i === 0 && images.length === 3 ? '1 / span 2' : undefined }} />
      ))}
    </div>
  );
}
