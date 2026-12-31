// Preview of a picked photo before upload. An image the browser cannot draw
// (HEIC from an iPhone outside Safari, for one) shows a file tile instead of a broken image.
// The upload itself does not depend on the preview.

import { useState } from 'react';
import { FileImage } from 'lucide-react';

export default function MediaPreview({
  src, file, alt, style,
}: Readonly<{ src: string; file?: File; alt: string; style?: React.CSSProperties }>) {
  const [failed, setFailed] = useState(false);
  const box: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', display: 'block', ...style };

  if (failed) {
    return (
      <div role="img" aria-label={alt}
        style={{ ...box, background: '#f1f5f9', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, padding: 6, boxSizing: 'border-box', color: '#64748b' }}>
        <FileImage size={22} aria-hidden="true" />
        <span style={{ fontSize: 10, textAlign: 'center', wordBreak: 'break-all', lineHeight: 1.2 }}>
          {file?.name ?? 'אין תצוגה מקדימה'}
        </span>
      </div>
    );
  }

  return <img src={src} alt={alt} onError={() => setFailed(true)} style={box} />;
}
