import { del } from '@vercel/blob';
import { requireAdmin } from './_lib/requireAdmin.js';

/** Admin-only: removes one file from Vercel Blob (used when a country or its
 * flag is deleted/replaced). Only URLs on this project's public blob host
 * under /countries/flags/ are accepted, so it can't be pointed at anything
 * else (songs, artist images, other stores). */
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
  if (!parsed.hostname.endsWith('.public.blob.vercel-storage.com') || !parsed.pathname.startsWith('/countries/flags/')) {
    response.status(400).json({ error: 'Only uploaded country flags can be deleted here.' });
    return;
  }

  try {
    await del(parsed.toString());
    response.status(200).json({ ok: true });
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
}
