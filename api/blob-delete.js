import { del } from '@vercel/blob';
import { requireAdmin } from './_lib/requireAdmin.js';

/** Admin-only: removes one file from Vercel Blob (a replaced song audio, an upload rolled back after a
 * failed save, or a deleted/replaced country flag). Only https URLs on THIS project's store (derived from
 * BLOB_READ_WRITE_TOKEN) under the folders below are accepted, so it can't be pointed at other stores or
 * artist images. */
const DELETABLE_PREFIXES = ['/music/', '/songs/audio/', '/songs/covers/', '/countries/flags/'];

/** Token format: vercel_blob_rw_<storeId>_<secret> -> <storeid>.public.blob.vercel-storage.com */
function storeHostname() {
  const storeId = String(process.env.BLOB_READ_WRITE_TOKEN || '').split('_')[3];
  return storeId ? `${storeId.toLowerCase()}.public.blob.vercel-storage.com` : '';
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    await requireAdmin(request);
  } catch (err) {
    response.status(401).json({ error: err.message || 'Unauthorized' });
    return;
  }

  const { url } = request.body ?? {};
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    response.status(400).json({ error: 'A valid url is required' });
    return;
  }
  const host = storeHostname();
  if (!host) {
    response.status(500).json({ error: 'Blob store is not configured (BLOB_READ_WRITE_TOKEN).' });
    return;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== host || !DELETABLE_PREFIXES.some((p) => parsed.pathname.startsWith(p))) {
    response.status(400).json({ error: 'Only song audio, song covers or country flags in this project\'s Blob store can be deleted here.' });
    return;
  }

  try {
    await del(parsed.toString());
    response.status(200).json({ ok: true });
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
}
