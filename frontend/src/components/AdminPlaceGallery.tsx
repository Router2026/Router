// Admin editor: every photo the place page shows, in one place.
//  • Place photos (locations.images): set as main, remove, upload, add by URL.
//    Changes apply when the form is saved (the server then deletes files no longer used).
//  • Community photos and videos (location_media): set a photo as main (on save), or delete
//    now (with confirm). Deleting also takes it off the place on the server.

import { useRef, useState } from 'react';
import { Play, Star, Trash2, Upload } from 'lucide-react';
import { api, toast, type LocationMedia } from '../api';
import ConfirmDelete from './ConfirmDelete';
import Spinner from './Spinner';
import RouterLogo from '../assets/logo.jpeg';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const chip: React.CSSProperties = {
  padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
  fontFamily: 'Heebo, sans-serif', background: 'transparent', display: 'inline-flex', alignItems: 'center', gap: 4,
  minHeight: 32,
};

function Thumb({ url, video }: Readonly<{ url: string; video?: boolean }>) {
  return (
    <div style={{ width: 56, height: 56, borderRadius: 10, overflow: 'hidden', flexShrink: 0, background: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {video
        ? <Play size={18} color="#fff" aria-hidden="true" />
        : <img loading="lazy" decoding="async" src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            onError={e => { (e.target as HTMLImageElement).src = RouterLogo; }} />}
    </div>
  );
}

function MainBadge() {
  return <div style={{ fontSize: 11, color: '#0d9e6e', fontWeight: 800, marginTop: 2 }}>✓ תמונה ראשית</div>;
}

export default function AdminPlaceGallery({
  locationId, mainImage, images, media, onChange, onMediaDeleted,
}: Readonly<{
  locationId: string | number;
  mainImage: string;
  images: string[];
  media: LocationMedia[];
  onChange: (next: { main_image: string; images: string[] }) => void;
  onMediaDeleted: (item: LocationMedia) => void;
}>) {
  const [newUrl, setNewUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const setMain = (url: string) => onChange({ main_image: url, images });
  const removeImage = (url: string) => {
    const rest = images.filter(i => i !== url);
    onChange({ main_image: mainImage === url ? (rest[0] ?? '') : mainImage, images: rest });
  };
  const addImages = (urls: string[]) => {
    const fresh = urls.filter(u => u && !images.includes(u));
    if (!fresh.length) return;
    onChange({ main_image: mainImage || fresh[0], images: [...images, ...fresh] });
  };

  const addUrl = () => {
    const url = newUrl.trim();
    if (!/^https?:\/\//.test(url)) { toast.error('כתובת תמונה צריכה להתחיל ב-https://'); return; }
    addImages([url]);
    setNewUrl('');
  };

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    if (files.some(f => !f.type.startsWith('image/'))) { toast.error('אפשר להעלות כאן רק תמונות'); return; }
    if (files.some(f => f.size > MAX_UPLOAD_BYTES)) { toast.error('תמונה גדולה מ-8MB'); return; }
    setUploading(true);
    try {
      // Storage only: the photo becomes a place photo, not a community upload by the admin.
      addImages(await Promise.all(files.map(f => api.locations.uploadPendingMedia(f))));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ההעלאה נכשלה');
    } finally {
      setUploading(false);
    }
  };

  const deleteMedia = async (item: LocationMedia) => {
    try {
      await api.locations.deleteMedia(locationId, item.id);
      toast.success(item.media_type === 'video' ? 'הסרטון נמחק' : 'התמונה נמחקה');
      onMediaDeleted(item);
    } catch {
      toast.error('המחיקה נכשלה. נסו שוב.');
    }
  };

  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, background: '#fff', borderRadius: 12, padding: '8px 12px' };
  const heading: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: '#1a2e2a', marginBottom: 8 };
  const note: React.CSSProperties = { fontSize: 12, color: '#64748b', marginTop: -4, marginBottom: 8 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section>
        <div style={heading}>תמונות המקום ({images.length})</div>
        <div style={note}>השינויים נשמרים בלחיצה על שמירה.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {images.length === 0 && (
            <div style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center', padding: '12px 0' }}>אין תמונות למקום</div>
          )}
          {images.map(url => (
            <div key={url} style={{ ...row, border: url === mainImage ? '2px solid #0d9e6e' : '1px solid #e2e8f0' }}>
              <Thumb url={url} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: '#64748b', wordBreak: 'break-all' }} title={url}>{url.length > 55 ? url.slice(0, 55) + '…' : url}</div>
                {url === mainImage && <MainBadge />}
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                {url !== mainImage && (
                  <button type="button" onClick={() => setMain(url)} style={{ ...chip, border: '1px solid #bbf7d0', color: '#0d9e6e' }}>
                    <Star size={12} aria-hidden="true" /> ראשית
                  </button>
                )}
                <button type="button" onClick={() => removeImage(url)} aria-label="הסר תמונה מהמקום"
                  style={{ ...chip, border: '1px solid #fecaca', color: '#ef4444' }}>
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}

          <input type="file" ref={fileRef} accept="image/*" multiple style={{ display: 'none' }} onChange={upload} />
          <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
              style={{ ...chip, padding: '10px 14px', border: '1.5px solid #0d9e6e', background: '#f0fdf8', color: '#0d9e6e', cursor: uploading ? 'wait' : 'pointer' }}>
              {uploading ? <Spinner size={12} /> : <Upload size={14} aria-hidden="true" />} העלאת תמונות
            </button>
            <input value={newUrl} onChange={e => setNewUrl(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addUrl(); }}
              placeholder="או כתובת תמונה https://..." aria-label="כתובת תמונה להוספה"
              style={{ flex: 1, minWidth: 160, border: '2px dashed #cbd5e1', borderRadius: 10, padding: '10px 12px', fontSize: 13, fontFamily: 'Heebo, sans-serif', outline: 'none', background: '#f8fafc' }} />
            <button type="button" onClick={addUrl}
              style={{ padding: '10px 14px', background: '#0d9e6e', color: '#fff', border: 'none', borderRadius: 10, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 13 }}>+ הוספה</button>
          </div>
        </div>
      </section>

      <section>
        <div style={heading}>תמונות וסרטונים מהקהילה ({media.length})</div>
        <div style={note}>מחיקה כאן מיידית ומוחקת גם את הקובץ.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {media.length === 0 && (
            <div style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center', padding: '12px 0' }}>אין העלאות מהקהילה</div>
          )}
          {media.map(item => {
            const isVideo = item.media_type === 'video';
            const isMain = !isVideo && item.media_url === mainImage;
            return (
              <div key={item.id} style={{ ...row, border: isMain ? '2px solid #0d9e6e' : '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                <Thumb url={item.media_url} video={isVideo} />
                <div style={{ flex: 1, minWidth: 120 }}>
                  <div style={{ fontSize: 13, color: '#1a2e2a', fontWeight: 700 }}>{item.username || 'משתמש'}</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    {isVideo ? 'סרטון · ' : ''}{new Date(item.created_at).toLocaleDateString('he-IL')}
                  </div>
                  {isMain && <MainBadge />}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  {!isVideo && !isMain && (
                    <button type="button" onClick={() => setMain(item.media_url)} style={{ ...chip, border: '1px solid #bbf7d0', color: '#0d9e6e' }}>
                      <Star size={12} aria-hidden="true" /> ראשית
                    </button>
                  )}
                  <ConfirmDelete label={isVideo ? 'מחק סרטון' : 'מחק תמונה'}
                    question={isVideo ? 'למחוק את הסרטון?' : 'למחוק את התמונה?'}
                    triggerStyle={{ border: '1px solid #fecaca', fontSize: 12 }}
                    onConfirm={() => deleteMedia(item)} />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
