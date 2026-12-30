import { upload } from '@vercel/blob/client';
import { auth } from '@/firebase';
import { slugify } from '@/lib/slug';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

/** Blob folder for song audio. The store is laid out as images/, music/, songs/ (covers), videos/. */
export const AUDIO_FOLDER = 'music';

/*
 * Deferred uploads: a form keeps the picked file as `{ file, ext, type, name, localUrl }` and only
 * sends it to Blob when the form itself is saved, so leaving the form leaves nothing on Blob.
 */
const TYPED_EXTENSION = /\.(mp3|m4a|aac|wav|ogg|flac|jpe?g|png|webp|gif|avif)$/i;

/** The name the pending file will get: URL-safe, always ending in the file's real extension. */
export function pendingBlobName(pending) {
  return `${slugify(pending.name.trim().replace(TYPED_EXTENSION, '')) || 'file'}.${pending.ext}`;
}

/** The `File` to hand to uploadAdminFile(). */
export function pendingToFile(pending) {
  return new File([pending.file], pendingBlobName(pending), { type: pending.type });
}

/** Friendly pre-flight check so a wrong/oversized file fails instantly in the
 * form instead of after a long upload that the server then rejects.
 * Returns an error message, or '' when the file is fine. */
export function validateUploadFile(file, kind) {
  if (!file) return '';
  const isImage = kind === 'image';
  if (!file.type.startsWith(isImage ? 'image/' : 'audio/')) {
    return isImage ? 'Please choose an image file.' : 'Please choose an audio file (mp3, m4a, wav, ogg, flac, aac).';
  }
  if (isImage && file.type === 'image/svg+xml') return 'SVG images are not allowed - use PNG, JPG, WebP or GIF.';
  const max = isImage ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
  if (file.size > max) return `That file is ${(file.size / 1048576).toFixed(1)} MB - the limit is ${max / 1048576} MB.`;
  return '';
}

/** "My Song (Final).MP3" -> "my-song-final.mp3": ASCII-only names keep blob
 * URLs clean and avoid encoding surprises with Vietnamese/special chars. */
function safeFileName(name) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  return `${slugify(base) || 'file'}${ext ? `.${ext}` : ''}`;
}

/** `upload()` hides the server's error text, so ask first whether the name is taken (api/blob-upload.js
 * enforces the same rule when issuing the token). Any other failure is left for upload() to report. */
async function assertNameIsFree(pathname, idToken) {
  const res = await fetch('/api/blob-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'juow.check-exists', payload: { pathname, clientPayload: idToken } }),
  });
  if (res.status !== 409) return;
  const data = await res.json().catch(() => ({}));
  throw new Error(data.error || 'File này đã tồn tại trên Blob, vui lòng đổi tên file trước khi tải lên.');
}

/**
 * Uploads a file straight from the browser to Vercel Blob (the file bytes
 * never touch our own server - only a short-lived token exchange does, via
 * /api/blob-upload). Returns the public blob URL to store on the
 * song/artist doc. Requires the signed-in user to be an admin.
 *
 * @param {File} file
 * @param {string} folder - e.g. 'songs/covers', AUDIO_FOLDER ('music'), 'artists/avatars'
 * @param {(percent: number) => void} [onProgress]
 */
export async function uploadAdminFile(file, folder, onProgress, { fileName } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to upload files.');
  const idToken = await user.getIdToken();

  // `fileName` (e.g. an artist's slug) names the file instead of the original
  // upload name, keeping only the extension - re-uploading replaces it.
  const ext = file.name.includes('.') ? `.${file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
  const finalName = fileName ? `${slugify(fileName) || 'file'}${ext}` : safeFileName(file.name);

  await assertNameIsFree(`${folder}/${finalName}`, idToken);

  const blob = await upload(`${folder}/${finalName}`, file, {
    access: 'public',
    handleUploadUrl: '/api/blob-upload',
    // @vercel/blob 0.27 ignores a `headers` option, so the ID token travels in
    // clientPayload (read by api/blob-upload.js).
    clientPayload: idToken,
    onUploadProgress: onProgress ? ({ percentage }) => onProgress(percentage) : undefined,
  });

  // A fixed file name is overwritten on re-upload; the query string makes the
  // saved URL change so browsers/CDN don't keep showing the previous image.
  return fileName ? `${blob.url}?v=${Date.now()}` : blob.url;
}
