// Adds a photo to a place's community gallery: a file from the device, or a link.

import { useState, useRef } from 'react';
import MediaPreview from './MediaPreview';
import { api, type LocationMedia } from '../api';
import { useAuth } from '../context/AuthContext';
import Glyph from './Glyph';

interface Props {
  locationId: number;
  onUploaded?: (mediaItem: LocationMedia) => void;
}

type UploadMode = 'file' | 'url';

const MAX_IMAGE_MB = 8;

function isImageFile(file: File) { return file.type.startsWith('image/'); }

// ── handleSubmit helpers (extracted to reduce cognitive complexity) ─────────────

interface ApiError {
  message?: string;
  code?: string;
  _earlyExit?: boolean;
}

function isApiError(err: unknown): err is ApiError {
  return typeof err === 'object' && err !== null;
}

function toApiError(err: unknown): ApiError {
  return isApiError(err) ? err : {};
}

function buildFileError(err: unknown): string {
  const { message, code } = toApiError(err);
  const msg: string = message ?? '';
  const errCode: string = code ?? '';
  if (errCode === 'LIMIT_REACHED') return 'הגעת למגבלת התמונות עבור מיקום זה';
  if (errCode === 'AUTH_ERROR' || msg.includes('401')) return 'פג תוקף ההתחברות — אנא רענן את הדף';
  if (msg.includes('413') || msg.toLowerCase().includes('too large') || msg.toLowerCase().includes('large'))
    return 'הקובץ גדול מדי — דחסו את התמונה או בחרו קובץ קטן יותר';
  if (msg.toLowerCase().includes('unsupported') || errCode === 'VALIDATION_ERROR')
    return 'סוג קובץ לא נתמך — בחרו תמונה: JPEG, PNG, WEBP, GIF או HEIC';
  if (msg.toLowerCase().includes('failed to fetch') || msg.toLowerCase().includes('network'))
    return 'בעיית רשת — בדוק את החיבור לאינטרנט ונסה שוב';
  return msg || 'העלאה נכשלה — ודא שהקובץ תקין ונסה שוב';
}

async function submitFileUpload(
  locationId: number,
  selectedFile: File | null,
  caption: string,
): Promise<ReturnType<typeof api.locations.uploadMedia>> {
  if (!selectedFile) throw Object.assign(new Error('בחרו קובץ'), { _earlyExit: true });
  return api.locations.uploadMedia(locationId, selectedFile, caption || undefined);
}

async function submitUrlUpload(
  locationId: number,
  urlInput: string,
  caption: string,
): Promise<ReturnType<typeof api.locations.uploadMediaUrl>> {
  const url = urlInput.trim();
  if (!url) throw Object.assign(new Error('הכניסו קישור'), { _earlyExit: true });
  if (!url.startsWith('http://') && !url.startsWith('https://'))
    throw Object.assign(new Error('הקישור חייב להתחיל ב-https://'), { _earlyExit: true });
  return api.locations.uploadMediaUrl(locationId, url, caption || undefined);
}

// ─────────────────────────────────────────────────────────────────────────────

export default function UploadPhotoButton({ locationId, onUploaded }: Props) {
  const { user, isGuest } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [mode, setMode] = useState<UploadMode>('file');
  const [urlInput, setUrlInput] = useState('');
  const [caption, setCaption] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  if (!user || isGuest) return null;

  const openModal = () => {
    setShowModal(true);
    setError(null);
    setUrlInput('');
    setSelectedFile(null);
    setPreview(null);
    setCaption('');
    // Use requestAnimationFrame so the dialog is in the DOM before calling showModal
    requestAnimationFrame(() => dialogRef.current?.showModal());
  };

  const closeModal = () => {
    if (preview && selectedFile) URL.revokeObjectURL(preview);
    dialogRef.current?.close();
    setShowModal(false);
    setSelectedFile(null);
    setPreview(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;

    if (!isImageFile(f)) {
      setError('סוג קובץ לא נתמך. בחרו תמונה (JPEG, PNG, WEBP).');
      return;
    }
    if (f.size > MAX_IMAGE_MB * 1024 * 1024) {
      setError(`התמונה גדולה מדי — מקסימום ${MAX_IMAGE_MB} MB`);
      return;
    }

    setSelectedFile(f);
    setError(null);
    const objectUrl = URL.createObjectURL(f);
    setPreview(objectUrl);
  };

  const handleSubmit = async () => {
    setError(null);
    setUploading(true);
    try {
      const res = mode === 'file'
        ? await submitFileUpload(locationId, selectedFile, caption)
        : await submitUrlUpload(locationId, urlInput, caption);
      closeModal();
      onUploaded?.(res.media);
    } catch (err: unknown) {
      if (toApiError(err)._earlyExit) {
        setError((err as Error).message);
      } else {
        setError(buildFileError(err));
      }
    } finally {
      setUploading(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSubmit();
    if (e.key === 'Escape') closeModal();
  };

  const captionInputId = 'upload-photo-caption';
  const urlInputId = 'upload-photo-url';

  return (
    <>

      <button
        onClick={openModal}
        style={{ width: '100%', padding: '16px', border: '2px dashed #0d9e6e', borderRadius: 18, background: '#f0fdf8', color: '#0d9e6e', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        העלאת תמונה
      </button>

      <dialog
        ref={dialogRef}
        aria-modal="true"
        style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 9000,
          display: showModal ? 'flex' : 'none', alignItems: 'center', justifyContent: 'center',
          padding: 20, border: 'none', maxWidth: '100vw', maxHeight: '100vh', width: '100%',
        }}
      >
        <button type="button" aria-hidden="true" onClick={closeModal} tabIndex={-1}
          style={{ position: 'fixed', inset: 0, background: 'transparent', border: 'none', cursor: 'default' }} />
        <div style={{ background: '#fff', borderRadius: 16, padding: '28px 24px', width: '100%', maxWidth: 440, direction: 'rtl', boxShadow: '0 24px 64px rgba(0,0,0,0.18)', maxHeight: '90vh', overflowY: 'auto', position: 'relative', zIndex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#1a2e2a', marginBottom: 6 }}>העלאת תמונה</div>
          <div style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
            עזרו למטיילים אחרים לראות איך נראה המקום
          </div>

          {/* Mode toggle */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            {(['file', 'url'] as UploadMode[]).map(m => (
              <button key={m} onClick={() => { setMode(m); setError(null); }}
                style={{ flex: 1, padding: '8px', borderRadius: 10, border: `2px solid ${mode === m ? '#0d9e6e' : '#e2e8f0'}`, background: mode === m ? '#f0fdf8' : '#fff', color: mode === m ? '#0d9e6e' : '#64748b', fontFamily: 'Heebo, sans-serif', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                {m === 'file' ? 'מהמכשיר' : 'קישור URL'}
              </button>
            ))}
          </div>

          {mode === 'file' ? (
            <>
              {/* No capture attribute, so a phone offers both the gallery and the camera */}
              <input
                type="file"
                ref={fileRef}
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
              {preview ? (
                <div style={{ position: 'relative', marginBottom: 12 }}>
                  <MediaPreview src={preview} file={selectedFile ?? undefined} alt="התמונה שנבחרה"
                    style={{ height: 160, borderRadius: 12, border: '2px solid #e2e8f0', boxSizing: 'border-box' }}
                  />
                  <button onClick={() => { setSelectedFile(null); setPreview(null); if (fileRef.current) fileRef.current.value = ''; }}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.5)', border: 'none', borderRadius: '50%', width: 28, height: 28, cursor: 'pointer', color: '#fff', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    ✕
                  </button>
                </div>
              ) : (
                <button onClick={() => fileRef.current?.click()}
                  style={{ width: '100%', height: 120, border: '2px dashed #cbd5e1', borderRadius: 12, background: '#f8fafc', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#64748b', marginBottom: 12 }}>
                  <span style={{ fontSize: 32 }}><Glyph e="📷" /></span>
                  <span style={{ fontSize: 13, fontWeight: 600, fontFamily: 'Heebo, sans-serif' }}>לחצו לבחירת תמונה</span>
                  <span style={{ fontSize: 11, color: '#64748b' }}>JPEG, PNG, WEBP, GIF, HEIC</span>
                  <span style={{ fontSize: 11, color: '#64748b' }}>עד {MAX_IMAGE_MB} MB</span>
                </button>
              )}
            </>
          ) : (
            <>
              <label htmlFor={urlInputId} style={{ fontSize: 13, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 6 }}>
                קישור לתמונה (https://)
              </label>
              <input
                id={urlInputId}
                type="url"
                value={urlInput}
                onChange={e => setUrlInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="https://i.imgur.com/example.jpg"
                autoFocus
                style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e2e8f0', fontSize: 14, direction: 'ltr', outline: 'none', boxSizing: 'border-box', marginBottom: 4 }}
              />
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 8 }}>
                העלה ל-Imgur / Cloudinary ואז הדבק את הקישור הישיר
              </div>
            </>
          )}

          {/* Caption */}
          <div style={{ marginBottom: 8 }}>
            <label htmlFor={captionInputId} style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>
              כיתוב (אופציונלי)
            </label>
            <input
              id={captionInputId}
              type="text"
              value={caption}
              onChange={e => setCaption(e.target.value)}
              placeholder="תיאור קצר של התמונה..."
              maxLength={200}
              style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #e2e8f0', fontSize: 13, fontFamily: 'Heebo, sans-serif', textAlign: 'right', outline: 'none', boxSizing: 'border-box', direction: 'rtl' }}
            />
          </div>

          {error && (
            <div style={{ marginTop: 4, marginBottom: 8, color: '#ef4444', fontSize: 13, fontWeight: 600 }}><Glyph e="⚠️" /> {error}</div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button onClick={handleSubmit}
              disabled={uploading || (mode === 'file' ? !selectedFile : !urlInput.trim())}
              style={{ flex: 1, padding: '12px', border: 'none', borderRadius: 12, background: uploading ? '#e2e8f0' : 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: uploading ? '#94a3b8' : '#fff', fontFamily: 'Heebo, sans-serif', fontWeight: 700, fontSize: 15, cursor: uploading ? 'not-allowed' : 'pointer' }}>
              {uploading ? 'מעלה...' : 'העלה'}
            </button>
            <button onClick={closeModal}
              style={{ padding: '12px 20px', border: '1.5px solid #e2e8f0', borderRadius: 12, background: '#fff', color: '#64748b', fontFamily: 'Heebo, sans-serif', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
              ביטול
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
