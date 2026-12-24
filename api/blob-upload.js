import { handleUpload } from '@vercel/blob/client';
import { del, list } from '@vercel/blob';
import { requireAdmin } from './_lib/requireAdmin.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
// Browsers report the same audio format under different MIME types (an .m4a
// is often "audio/x-m4a", a .wav "audio/x-wav", an .mp3 sometimes "audio/mp3"),
// so the old 3-type list rejected perfectly good files.
const AUDIO_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/flac',
  'audio/x-flac',
];

const MB = 1024 * 1024;

// The admin forms only ever upload under these folders (see FileUploadField's
// `folder` prop) - refuse anything else, plus any path-traversal attempt.
// Blob layout: music/ (song audio), songs/ (covers), images/, videos/.
const ALLOWED_PATH = /^(music|songs|artists|countries|images\/Artist)\/[a-z0-9._/-]+$/i;

const DUPLICATE_MESSAGE = 'File này đã tồn tại trên Blob, vui lòng đổi tên file trước khi tải lên.';

/** images/Artist/ keeps its "re-upload replaces" behaviour, so it never counts as a duplicate.
 * `list` + exact match works on every @vercel/blob version (`head` by pathname does not). */
async function isDuplicate(pathname) {
  if (pathname.startsWith('images/Artist/')) return false;
  const { blobs } = await list({ prefix: pathname });
  return blobs.some((b) => b.pathname === pathname);
}

/**
 * Issues short-lived, scoped upload tokens for @vercel/blob's client-side
 * `upload()` - the admin UI uploads cover art / audio files straight to Blob
 * from the browser, never routing the file bytes through this function (only
 * this small token exchange does). Requires the Blob store to be connected
 * to this Vercel project (BLOB_READ_WRITE_TOKEN) and ADMIN_EMAILS to be set.
 */
export default async function handler(request, response) {
  // Only the browser's token request needs an admin. The upload-completed callback comes from
  // Vercel without any ID token; handleUpload verifies its x-vercel-signature instead.
  if (request.body?.type !== 'blob.upload-completed') {
    // The ID token arrives in clientPayload: @vercel/blob 0.27 `upload()` can't send headers.
    const idToken = request.body?.payload?.clientPayload;
    try {
      await requireAdmin({ headers: { authorization: idToken ? `Bearer ${idToken}` : '' } });
    } catch (err) {
      response.status(401).json({ error: err.message || 'Unauthorized' });
      return;
    }
  }

  // Pre-flight from lib/blobUpload.js (admin already verified above): `upload()` swallows the server's
  // error text, so the form asks first to be able to show the duplicate-name message.
  if (request.body?.type === 'juow.check-exists') {
    try {
      const exists = await isDuplicate(String(request.body?.payload?.pathname ?? ''));
      response.status(exists ? 409 : 200).json(exists ? { error: DUPLICATE_MESSAGE } : { exists: false });
    } catch (error) {
      response.status(500).json({ error: error.message });
    }
    return;
  }

  try {
    const jsonResponse = await handleUpload({
      body: request.body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!ALLOWED_PATH.test(pathname) || pathname.includes('..')) {
          throw new Error('Uploads are only allowed under music/, songs/, artists/, countries/ and images/Artist/.');
        }
        const isAudio = pathname.startsWith('music/');

        // images/Artist/<slug>.<ext> are fixed, slug-named files: no random
        // suffix, and a re-upload replaces the old file (whatever its
        // extension was). This @vercel/blob version can't overwrite in place,
        // so the previous copy is removed just before the new one is allowed.
        if (pathname.startsWith('images/Artist/')) {
          const base = pathname.replace(/\.[^./]+$/, '');
          const { blobs } = await list({ prefix: `${base}.` });
          const stale = blobs.filter((b) => b.pathname.replace(/\.[^./]+$/, '') === base);
          if (stale.length > 0) await del(stale.map((b) => b.url));
          return {
            allowedContentTypes: IMAGE_TYPES,
            addRandomSuffix: false,
            maximumSizeInBytes: 10 * MB,
            cacheControlMaxAge: 60,
            tokenPayload: JSON.stringify({ pathname }),
          };
        }

        // Enforced here too (not only in the pre-flight): no token for a name that is already taken.
        if (await isDuplicate(pathname)) throw new Error(DUPLICATE_MESSAGE);

        return {
          allowedContentTypes: isAudio ? AUDIO_TYPES : IMAGE_TYPES,
          addRandomSuffix: false,
          allowOverwrite: false,
          // Audio: a full song. Images: cover art/avatars never need more than 10MB.
          maximumSizeInBytes: isAudio ? 50 * MB : 10 * MB,
          tokenPayload: JSON.stringify({ pathname }),
        };
      },
      onUploadCompleted: async () => {
        // Nothing to do server-side - the admin form reads the resulting
        // blob URL straight from the client-side upload() result and saves
        // it onto the song/artist doc itself.
      },
    });
    response.status(200).json(jsonResponse);
  } catch (error) {
    response.status(error.message === DUPLICATE_MESSAGE ? 409 : 400).json({ error: error.message });
  }
}
