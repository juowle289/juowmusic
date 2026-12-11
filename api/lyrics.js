import { requireUser } from './_lib/requireUser.js';
import { createCache } from './_lib/memo.js';
import { norm } from './_lib/ytScore.js';

/**
 * LRCLIB proxy: GET /api/lyrics?title=..&artist=..[&album=..][&duration=SECONDS]
 *
 * LRCLIB is free and keyless, but asks clients to identify themselves with a
 * User-Agent - a browser can't set that header, which is the main reason this
 * goes through a function. Strategy: exact lookup (/api/get) first, then a fuzzy
 * search (/api/search) ranked by title / artist / duration. A miss is a normal
 * 200 { found: false }, not an error. Lyrics are never stored server-side.
 */
const BASE = 'https://lrclib.net/api';
const UA = process.env.LRCLIB_USER_AGENT || 'JuowMusic/1.0 (https://juowmusic.vercel.app)';
const hitCache = createCache(6 * 3600e3, 800);
const missCache = createCache(30 * 60e3, 800);

const one = (v) => (Array.isArray(v) ? v[0] : v);
const send = (res, status, body) => res.status(status).json(body);

async function lrclib(path, params) {
  const url = new URL(`${BASE}/${path}`);
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && url.searchParams.set(k, v));
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Lrclib-Client': UA, Accept: 'application/json' } });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  return res.json();
}

const hasText = (r) => r && (r.syncedLyrics || r.plainLyrics || r.instrumental);

export function pickBest(results, { title, artist, durationSec }) {
  const wantTitle = norm(title);
  const wantArtist = norm(artist);
  let best = null;
  let bestScore = -Infinity;
  for (const r of results || []) {
    if (!hasText(r)) continue;
    let s = 0;
    if (r.syncedLyrics) s += 10;
    if (durationSec && r.duration) {
      const diff = Math.abs(r.duration - durationSec);
      s += diff <= 2 ? 40 : diff <= 5 ? 25 : diff <= 10 ? 5 : -15;
    }
    const t = norm(r.trackName);
    if (t === wantTitle) s += 25;
    else if (t.includes(wantTitle) || wantTitle.includes(t)) s += 10;
    const a = norm(r.artistName);
    if (a && wantArtist && (a.includes(wantArtist) || wantArtist.includes(a))) s += 15;
    if (s > bestScore) [best, bestScore] = [r, s];
  }
  return bestScore >= 20 ? best : null;
}

const shape = (r) => ({
  found: true,
  source: 'LRCLIB',
  id: r.id,
  trackName: r.trackName,
  artistName: r.artistName,
  albumName: r.albumName,
  duration: r.duration,
  instrumental: Boolean(r.instrumental),
  plain: r.plainLyrics || null,
  synced: r.syncedLyrics || null,
});

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'private, max-age=3600');
  if (request.method !== 'GET') return send(response, 405, { error: 'method_not_allowed' });
  try {
    await requireUser(request);
  } catch {
    return send(response, 401, { error: 'unauthorized' });
  }

  const q = request.query || {};
  const title = String(one(q.title) || '').slice(0, 200).trim();
  const artist = String(one(q.artist) || '').slice(0, 200).trim();
  const album = String(one(q.album) || '').slice(0, 200).trim();
  const durationSec = Math.max(0, Math.round(Number(one(q.duration)) || 0));
  if (!title || !artist) return send(response, 400, { error: 'bad_request', message: 'title and artist are required.' });

  const key = `${norm(title)}|${norm(artist)}|${durationSec}`;
  const cached = hitCache.get(key);
  if (cached) return send(response, 200, cached);
  if (missCache.get(key)) return send(response, 200, { found: false });

  try {
    // 1. Exact lookup. LRCLIB matches duration within +-2 s when it is given.
    let record = await lrclib('get', { track_name: title, artist_name: artist, album_name: album, duration: durationSec || undefined });
    // 2. Fuzzy search, ranked locally.
    if (!hasText(record)) {
      const results = await lrclib('search', { track_name: title, artist_name: artist });
      record = pickBest(results, { title, artist, durationSec });
      if (!record) {
        const loose = await lrclib('search', { q: `${artist} ${title}` });
        record = pickBest(loose, { title, artist, durationSec });
      }
    }
    if (!hasText(record)) {
      missCache.set(key, true);
      return send(response, 200, { found: false });
    }
    const body = shape(record);
    hitCache.set(key, body);
    return send(response, 200, body);
  } catch (error) {
    console.error('[api/lyrics]', error);
    return send(response, 502, { error: 'lrclib_unavailable', message: 'The lyrics service is not reachable right now.' });
  }
}
